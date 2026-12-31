import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Download,
  Loader2,
  QrCode,
  RotateCcw,
  ScanLine,
  Upload,
} from 'lucide-react';
import { compressImageForOcr, playBeep } from '../lib/imageUtils';
import {
  issueQueueTicket,
  previewNextQueueNumber,
  updateTicketFromPatientBarcode,
} from '../lib/queueService';
import {
  BLUEPRINT_LIMITS,
  formatDateId,
  parseStructuredQrPayload,
} from '../lib/validation';
import type { ExtractedLabelResult, PenjaminType, QueueEntry } from '../types/queue';

type PatientStep = 'qr' | 'barcode' | 'done';

interface PatientPanelProps {
  activeDate: string;
  defaultServiceType?: 'Non-Racikan' | 'Racikan';
  onTicketReady: (entry: QueueEntry) => void;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
];

const QR_VIEWPORT_ID = 'patient-qr-reader';
const BARCODE_VIEWPORT_ID = 'patient-barcode-reader';

export function PatientPanel({
  activeDate,
  defaultServiceType,
  onTicketReady,
}: PatientPanelProps) {
  const [step, setStep] = useState<PatientStep>('qr');
  const [currentTicket, setCurrentTicket] = useState<QueueEntry | null>(null);

  // Step 1 QR camera state
  const [qrCamActive, setQrCamActive] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrProcessing, setQrProcessing] = useState(false);
  const qrScannerRef = useRef<Html5Qrcode | null>(null);
  const qrFileInputRef = useRef<HTMLInputElement | null>(null);
  const qrLockRef = useRef(false);

  // Step 2 barcode scan & patient form state
  const [barcodeCamActive, setBarcodeCamActive] = useState(false);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  const [analyzingBarcode, setAnalyzingBarcode] = useState(false);
  const [analysisLabel, setAnalysisLabel] = useState('');
  const [savingFinal, setSavingFinal] = useState(false);
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [barcodeDetectedMsg, setBarcodeDetectedMsg] = useState<string | null>(null);

  const [namaPasien, setNamaPasien] = useState('');
  const [noRm, setNoRm] = useState('');
  const [poliUnit, setPoliUnit] = useState('');
  const [tanggalLahir, setTanggalLahir] = useState('');
  const [jenisPenjamin, setJenisPenjamin] = useState<PenjaminType>('BPJS');
  const [serviceType, setServiceType] = useState<'Non-Racikan' | 'Racikan'>('Non-Racikan');
  const [rawBarcode, setRawBarcode] = useState('');

  const barcodeScannerRef = useRef<Html5Qrcode | null>(null);
  const barcodeFileInputRef = useRef<HTMLInputElement | null>(null);
  const barcodeLockRef = useRef(false);

  const stopScannerInstance = useCallback(async (ref: { current: Html5Qrcode | null }) => {
    const inst = ref.current;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
        inst.clear();
      } catch {
        // Ignore teardown errors
      }
      ref.current = null;
    }
  }, []);

  const stopAllCameras = useCallback(async () => {
    await stopScannerInstance(qrScannerRef);
    await stopScannerInstance(barcodeScannerRef);
    setQrCamActive(false);
    setBarcodeCamActive(false);
  }, [stopScannerInstance]);

  useEffect(() => {
    return () => {
      void stopAllCameras();
    };
  }, [stopAllCameras]);

  const tryDecodeFile = async (file: File): Promise<string> => {
    const tempId = 'patient-temp-file-decoder';
    let el = document.getElementById(tempId);
    if (!el) {
      el = document.createElement('div');
      el.id = tempId;
      el.style.display = 'none';
      document.body.appendChild(el);
    }
    const decoder = new Html5Qrcode(tempId, { formatsToSupport: SUPPORTED_FORMATS, verbose: false });
    try {
      const text = await decoder.scanFile(file, false);
      return text?.trim() || '';
    } catch {
      return '';
    } finally {
      try {
        decoder.clear();
      } catch {
        // Ignore
      }
    }
  };

  // Handle successful QR scan in Step 1 -> immediately issue queue number and jump to Step 2
  const handleQrSuccess = useCallback(
    async (decodedText: string) => {
      if (qrLockRef.current) return;
      qrLockRef.current = true;
      setQrError(null);
      setQrProcessing(true);

      try {
        playBeep('success');
        await stopScannerInstance(qrScannerRef);
        setQrCamActive(false);

        const parsed = parseStructuredQrPayload(decodedText);
        const isUrlQr = /^https?:\/\//i.test(decodedText.trim());
        const initialService: 'Non-Racikan' | 'Racikan' =
          parsed.jenisLayanan === 'Racikan'
            ? 'Racikan'
            : defaultServiceType === 'Racikan'
              ? 'Racikan'
              : 'Non-Racikan';

        const created = await issueQueueTicket({
          dateKey: activeDate,
          serviceType: initialService,
          noRm:
            parsed.noRm ||
            (isUrlQr ? '-' : decodedText.trim().slice(0, BLUEPRINT_LIMITS.noRmMaxLength)) ||
            '-',
          namaPasien: parsed.namaPasien || 'Menunggu Scan Barcode',
          tanggalLahir: parsed.tanggalLahir || '',
          poliUnit: parsed.poliUnit || '',
          jenisPenjamin:
            parsed.jenisPenjamin !== 'Tidak Diketahui' ? parsed.jenisPenjamin : 'BPJS',
          rawBarcode: parsed.rawBarcode || decodedText.trim().slice(0, BLUEPRINT_LIMITS.rawBarcodeMaxLength),
          sourceMethod: 'scan_qr',
          catatan: 'Tiket dibuat dari scan QR Panel Pasien.',
        });

        setCurrentTicket(created);
        setServiceType(initialService);
        setNamaPasien(parsed.namaPasien || '');
        setNoRm(parsed.noRm || '');
        setPoliUnit(parsed.poliUnit || '');
        setTanggalLahir(parsed.tanggalLahir || '');
        setJenisPenjamin(parsed.jenisPenjamin !== 'Tidak Diketahui' ? parsed.jenisPenjamin : 'BPJS');
        setRawBarcode(parsed.rawBarcode || decodedText.trim());
        setBarcodeDetectedMsg(null);
        setBarcodeError(null);
        setUploadedPreview(null);
        onTicketReady(created);

        // Immediately advance to Patient Barcode Scan step
        setStep('barcode');
      } catch (err) {
        setQrError(err instanceof Error ? err.message : 'Gagal membuat nomor antrian dari QR code.');
      } finally {
        setQrProcessing(false);
        setTimeout(() => {
          qrLockRef.current = false;
        }, 600);
      }
    },
    [activeDate, defaultServiceType, onTicketReady, stopScannerInstance],
  );

  const startQrCamera = useCallback(async () => {
    setQrError(null);
    try {
      await stopScannerInstance(qrScannerRef);
      const el = document.getElementById(QR_VIEWPORT_ID);
      if (!el) return;

      const scanner = new Html5Qrcode(QR_VIEWPORT_ID, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      qrScannerRef.current = scanner;

      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 }, aspectRatio: 1.0 },
        (decodedText) => {
          void handleQrSuccess(decodedText);
        },
        () => {
          // Ignore frame misses
        },
      );
      setQrCamActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
        setQrError('Izin kamera belum diaktifkan. Izinkan akses kamera atau unggah foto QR code di bawah.');
      } else {
        setQrError('Kamera tidak tersedia pada perangkat ini. Silakan unggah foto QR code.');
      }
      setQrCamActive(false);
    }
  }, [handleQrSuccess, stopScannerInstance]);

  // Auto-start QR camera whenever user is on Step 1
  useEffect(() => {
    if (step !== 'qr') {
      void stopScannerInstance(qrScannerRef);
      setQrCamActive(false);
      return;
    }
    const timer = setTimeout(() => {
      void startQrCamera();
    }, 200);
    return () => {
      clearTimeout(timer);
      void stopScannerInstance(qrScannerRef);
    };
  }, [step, startQrCamera, stopScannerInstance]);

  const handleQrFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setQrError(null);
    setQrProcessing(true);

    try {
      const decoded = await tryDecodeFile(file);
      if (decoded) {
        await handleQrSuccess(decoded);
      } else {
        setQrError('QR code tidak terbaca dari foto ini. Pastikan foto jelas dan tidak buram.');
      }
    } catch {
      setQrError('Gagal membaca file QR code.');
    } finally {
      setQrProcessing(false);
      if (qrFileInputRef.current) qrFileInputRef.current.value = '';
    }
  };

  // Step 2: Live barcode camera scan
  const startBarcodeCamera = async () => {
    setBarcodeError(null);
    try {
      await stopScannerInstance(barcodeScannerRef);
      const el = document.getElementById(BARCODE_VIEWPORT_ID);
      if (!el) return;

      const scanner = new Html5Qrcode(BARCODE_VIEWPORT_ID, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      barcodeScannerRef.current = scanner;

      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 180 }, aspectRatio: 1.333 },
        async (decodedText) => {
          if (barcodeLockRef.current) return;
          barcodeLockRef.current = true;
          playBeep('success');

          await stopScannerInstance(barcodeScannerRef);
          setBarcodeCamActive(false);

          const parsed = parseStructuredQrPayload(decodedText);
          setRawBarcode(parsed.rawBarcode || decodedText);
          if (parsed.namaPasien) setNamaPasien(parsed.namaPasien);
          if (parsed.noRm) setNoRm(parsed.noRm);
          if (parsed.poliUnit) setPoliUnit(parsed.poliUnit);
          if (parsed.tanggalLahir) setTanggalLahir(parsed.tanggalLahir);
          if (parsed.jenisPenjamin !== 'Tidak Diketahui') setJenisPenjamin(parsed.jenisPenjamin);
          if (parsed.jenisLayanan === 'Racikan') setServiceType('Racikan');

          setBarcodeDetectedMsg(
            parsed.namaPasien
              ? 'Data pasien berhasil terbaca dari barcode.'
              : 'Kode barcode terbaca. Jika nama/poli belum terisi, unggah foto label pasien atau lengkapi di bawah.',
          );

          setTimeout(() => {
            barcodeLockRef.current = false;
          }, 800);
        },
        () => {
          // Ignore frame misses
        },
      );
      setBarcodeCamActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
        setBarcodeError('Izin kamera ditolak. Gunakan tombol Foto / Upload Label Barcode.');
      } else {
        setBarcodeError('Kamera tidak tersedia. Gunakan tombol Foto / Upload Label Barcode.');
      }
      setBarcodeCamActive(false);
    }
  };

  // Step 2: Upload/take photo of patient barcode label -> local decode + Gemini OCR
  const handleBarcodePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setBarcodeError(null);
    setBarcodeDetectedMsg(null);
    setAnalyzingBarcode(true);
    setAnalysisLabel('Membaca barcode pasien...');
    await stopScannerInstance(barcodeScannerRef);
    setBarcodeCamActive(false);

    try {
      const [compressed, localCode] = await Promise.all([
        compressImageForOcr(file),
        tryDecodeFile(file),
      ]);
      setUploadedPreview(compressed.dataUrl);
      const parsedLocal = parseStructuredQrPayload(localCode);

      setAnalysisLabel('Mendeteksi nama, No. RM, poli & tanggal lahir...');
      let ocr: ExtractedLabelResult | null = null;
      try {
        const res = await fetch('/api/extract-label', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: compressed.base64,
            mimeType: compressed.mimeType,
            rawBarcodeHint: localCode,
          }),
        });
        const data = await res.json();
        if (res.ok) {
          ocr = data as ExtractedLabelResult;
        } else {
          setBarcodeError(data?.error || 'Sebagian teks label belum terbaca otomatis.');
        }
      } catch {
        setBarcodeError('Layanan pembaca otomatis tidak terhubung. Lengkapi data secara manual.');
      }

      const nextNama = ocr?.namaPasien || parsedLocal.namaPasien || namaPasien;
      const nextRm = ocr?.noRm || parsedLocal.noRm || localCode || noRm;
      const nextPoli = ocr?.poliUnit || parsedLocal.poliUnit || poliUnit;
      const nextDob = ocr?.tanggalLahir || parsedLocal.tanggalLahir || tanggalLahir;
      const nextBarcode = localCode || ocr?.rawBarcode || rawBarcode;

      setNamaPasien(nextNama);
      setNoRm(nextRm);
      setPoliUnit(nextPoli);
      setTanggalLahir(nextDob);
      setRawBarcode(nextBarcode);

      if (ocr?.jenisPenjamin && ocr.jenisPenjamin !== 'Tidak Diketahui') {
        setJenisPenjamin(ocr.jenisPenjamin);
      } else if (parsedLocal.jenisPenjamin !== 'Tidak Diketahui') {
        setJenisPenjamin(parsedLocal.jenisPenjamin);
      }

      if (ocr?.jenisLayanan === 'Racikan' || parsedLocal.jenisLayanan === 'Racikan') {
        setServiceType('Racikan');
      }

      playBeep('success');
      if (nextNama || nextRm) {
        setBarcodeDetectedMsg('Data label berhasil dideteksi dan diisi otomatis.');
      }
    } catch (err) {
      setBarcodeError(err instanceof Error ? err.message : 'Gagal memproses foto barcode pasien.');
    } finally {
      setAnalyzingBarcode(false);
      setAnalysisLabel('');
      if (barcodeFileInputRef.current) barcodeFileInputRef.current.value = '';
    }
  };

  const handleCompleteRegistration = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentTicket) return;
    setBarcodeError(null);
    setSavingFinal(true);

    try {
      const updated = await updateTicketFromPatientBarcode(currentTicket.dateKey, currentTicket.id, {
        namaPasien,
        noRm,
        poliUnit,
        tanggalLahir,
        serviceType,
        rawBarcode,
        jenisPenjamin,
      });
      await stopAllCameras();
      setCurrentTicket(updated);
      onTicketReady(updated);
      playBeep('success');
      setStep('done');
    } catch (err) {
      setBarcodeError(err instanceof Error ? err.message : 'Gagal menyimpan data antrian.');
    } finally {
      setSavingFinal(false);
    }
  };

  const handleResetToQr = async () => {
    await stopAllCameras();
    setCurrentTicket(null);
    setNamaPasien('');
    setNoRm('');
    setPoliUnit('');
    setTanggalLahir('');
    setJenisPenjamin('BPJS');
    setServiceType('Non-Racikan');
    setRawBarcode('');
    setUploadedPreview(null);
    setBarcodeDetectedMsg(null);
    setBarcodeError(null);
    setQrError(null);
    setStep('qr');
  };

  // STEP 1: ONLY QR CODE SCANNER
  if (step === 'qr') {
    return (
      <div className="min-h-[calc(100vh-80px)] flex flex-col items-center justify-center px-4 py-8">
        <div className="w-full max-w-md space-y-6 text-center">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Scan QR Code
            </h1>
            <p className="text-sm text-slate-600">
              Arahkan QR code ke kamera untuk langsung mendapatkan nomor antrian.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
            <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-slate-950 flex items-center justify-center">
              <div id={QR_VIEWPORT_ID} className="w-full h-full flex items-center justify-center" />

              {!qrCamActive && !qrProcessing && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950 text-white p-6 text-center">
                  <QrCode className="w-12 h-12 text-teal-400 mb-3" />
                  <p className="text-sm font-medium">Menyiapkan kamera scan QR...</p>
                  <button
                    type="button"
                    onClick={() => void startQrCamera()}
                    className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-teal-700 hover:bg-teal-600 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4" />
                    Aktifkan Kamera
                  </button>
                </div>
              )}

              {qrProcessing && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-white p-6 text-center">
                  <Loader2 className="w-10 h-10 text-teal-400 animate-spin mb-3" />
                  <p className="text-sm font-medium">Membuat nomor antrian...</p>
                </div>
              )}
            </div>

            {qrError && (
              <div className="flex items-start gap-2 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 text-left">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{qrError}</span>
              </div>
            )}

            <input
              ref={qrFileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleQrFileUpload(e)}
              className="sr-only"
              id="patient-qr-upload"
            />

            <div className="flex items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={qrProcessing}
                onClick={() => qrFileInputRef.current?.click()}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Upload Foto QR
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const downloadQueueNumberPng = (ticket: QueueEntry) => {
    const canvas = document.createElement('canvas');
    canvas.width = 760;
    canvas.height = 680;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clean white card background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle outer border and top accent bar
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);
    ctx.fillStyle = '#0F766E';
    ctx.fillRect(36, 36, canvas.width - 72, 16);

    // Label
    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'center';
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Nomor Antrian', canvas.width / 2, 150);

    // Queue Number
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 136px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(ticket.queueNumber, canvas.width / 2, 305);

    // Divider line
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(96, 375);
    ctx.lineTo(canvas.width - 96, 375);
    ctx.stroke();

    // Nama Pasien & Poli (no QR)
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Nama Pasien', 96, 445);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 28px "Plus Jakarta Sans", system-ui, sans-serif';
    const displayNama = ticket.namaPasien.length > 28
      ? `${ticket.namaPasien.slice(0, 27)}…`
      : ticket.namaPasien;
    ctx.fillText(displayNama, canvas.width - 96, 445);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Poli', 96, 515);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
    const poliVal = ticket.poliUnit || '-';
    const displayPoli = poliVal.length > 28 ? `${poliVal.slice(0, 27)}…` : poliVal;
    ctx.fillText(displayPoli, canvas.width - 96, 515);

    const pngUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = `antrian-${ticket.queueNumber}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // STEP 2: BARCODE PASIEN SCAN + AUTO-DETECTED FIELDS + RACIKAN / NON-RACIKAN
  if (step === 'barcode' && currentTicket) {
    const upcomingQueueNumber =
      serviceType === currentTicket.serviceType
        ? currentTicket.queueNumber
        : previewNextQueueNumber(currentTicket.dateKey, serviceType);

    return (
      <div className="w-full max-w-2xl mx-auto px-4 py-8 space-y-6">
        {/* Live preview of exact queue number the patient will receive */}
        <div className="bg-white border border-slate-200 rounded-2xl px-6 py-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-teal-700">
              Nomor Antrian yang Akan Didapat · {serviceType}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {formatDateId(currentTicket.dateKey)}
            </p>
          </div>
          <span className="font-mono text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 tabular-nums">
            {upcomingQueueNumber}
          </span>
        </div>

        {/* Barcode scanner & auto-filled patient identity form */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Scan Barcode Pasien
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Arahkan kamera atau unggah foto barcode/label pasien untuk mengisi nama, nomor RM,
              poli, dan tanggal lahir secara otomatis.
            </p>
          </div>

          <input
            ref={barcodeFileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleBarcodePhotoUpload(e)}
            className="sr-only"
            id="patient-barcode-upload"
          />

          {/* Barcode camera / photo controls */}
          <div className="space-y-3">
            {barcodeCamActive && (
              <div className="rounded-xl overflow-hidden bg-slate-950 p-2">
                <div id={BARCODE_VIEWPORT_ID} className="w-full" />
              </div>
            )}

            {uploadedPreview && !barcodeCamActive && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex justify-center">
                <img
                  src={uploadedPreview}
                  alt="Foto label barcode pasien"
                  className="max-h-36 object-contain rounded"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={analyzingBarcode}
                onClick={() => barcodeFileInputRef.current?.click()}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-teal-400 rounded-xl transition-colors whitespace-nowrap"
              >
                {analyzingBarcode ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {analysisLabel || 'Membaca...'}
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    Foto / Upload Barcode Pasien
                  </>
                )}
              </button>

              {!barcodeCamActive ? (
                <button
                  type="button"
                  disabled={analyzingBarcode}
                  onClick={() => void startBarcodeCamera()}
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap"
                >
                  <ScanLine className="w-4 h-4" />
                  Scan Kamera Barcode
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void stopScannerInstance(barcodeScannerRef);
                    setBarcodeCamActive(false);
                  }}
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors whitespace-nowrap"
                >
                  <CameraOff className="w-4 h-4" />
                  Hentikan Kamera
                </button>
              )}
            </div>

            {barcodeDetectedMsg && (
              <div className="flex items-center gap-2 p-3 bg-teal-50/70 border border-teal-200/80 rounded-lg text-xs text-teal-900">
                <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                <span>{barcodeDetectedMsg}</span>
              </div>
            )}

            {barcodeError && (
              <div className="flex items-start gap-2 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{barcodeError}</span>
              </div>
            )}
          </div>

          <form onSubmit={(e) => void handleCompleteRegistration(e)} className="space-y-5 pt-2 border-t border-slate-100">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="pt-nama" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Pasien <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pt-nama"
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.namaPasienMaxLength}
                  value={namaPasien}
                  onChange={(e) => setNamaPasien(e.target.value)}
                  placeholder="Terisi otomatis dari barcode pasien"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400"
                />
              </div>

              <div>
                <label htmlFor="pt-rm" className="block text-xs font-semibold text-slate-700 mb-1">
                  No. RM <span className="text-rose-600">*</span>
                </label>
                <input
                  id="pt-rm"
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.noRmMaxLength}
                  value={noRm}
                  onChange={(e) => setNoRm(e.target.value)}
                  placeholder="Terisi otomatis"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 placeholder:font-sans tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="pt-dob" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tanggal Lahir
                </label>
                <input
                  id="pt-dob"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.tanggalLahirMaxLength}
                  value={tanggalLahir}
                  onChange={(e) => setTanggalLahir(e.target.value)}
                  placeholder="Terisi otomatis"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="pt-poli" className="block text-xs font-semibold text-slate-700 mb-1">
                  Poli / Unit
                </label>
                <input
                  id="pt-poli"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.poliUnitMaxLength}
                  value={poliUnit}
                  onChange={(e) => setPoliUnit(e.target.value)}
                  placeholder="Terisi otomatis (contoh: Poli Dalam)"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* Pilihan Racikan / Non-Racikan */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">
                Pilih Jenis Obat <span className="text-rose-600">*</span>
              </p>
              <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Pilih jenis obat">
                <button
                  type="button"
                  role="radio"
                  aria-checked={serviceType === 'Non-Racikan'}
                  onClick={() => setServiceType('Non-Racikan')}
                  className={`min-h-[64px] p-4 rounded-xl border text-left transition-colors ${
                    serviceType === 'Non-Racikan'
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-sm font-bold">Non-Racikan</p>
                  <p className="text-xs opacity-80 mt-0.5">Obat jadi · Seri A</p>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={serviceType === 'Racikan'}
                  onClick={() => setServiceType('Racikan')}
                  className={`min-h-[64px] p-4 rounded-xl border text-left transition-colors ${
                    serviceType === 'Racikan'
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-sm font-bold">Racikan</p>
                  <p className="text-xs opacity-80 mt-0.5">Puyer / kapsul · Seri R</p>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={savingFinal || analyzingBarcode}
                className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-teal-400 rounded-xl transition-colors whitespace-nowrap"
              >
                {savingFinal ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  'Selesai & Ambil Tiket'
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleResetToQr()}
                className="min-h-[48px] px-4 py-3 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap"
              >
                Ulangi
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // STEP 3: FINAL DISPLAY (NO QR — ONLY NOMOR ANTRIAN, NAMA PASIEN, AND POLI)
  if (step === 'done' && currentTicket) {
    return (
      <div className="min-h-[calc(100vh-80px)] flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-6">
          <div className="py-6 border-y border-slate-200">
            <p className="text-xs font-medium text-slate-500">Nomor Antrian</p>
            <p className="font-mono text-6xl font-bold tracking-tight text-slate-900 tabular-nums mt-2">
              {currentTicket.queueNumber}
            </p>
          </div>

          <div className="text-left text-sm space-y-3">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 shrink-0">Nama Pasien</span>
              <span className="font-semibold text-slate-900 text-right">
                {currentTicket.namaPasien}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 shrink-0">Poli</span>
              <span className="font-semibold text-slate-900 text-right">
                {currentTicket.poliUnit || '-'}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => downloadQueueNumberPng(currentTicket)}
              className="w-full sm:flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Download Nomor Antrian
            </button>
            <button
              type="button"
              onClick={() => void handleResetToQr()}
              className="w-full sm:flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Pasien Berikutnya
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
