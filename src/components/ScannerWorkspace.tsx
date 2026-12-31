import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  Printer,
  RotateCcw,
  ScanLine,
  Upload,
  AlertCircle,
  Volume2,
  Check,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { compressImageForOcr, playBeep, speakQueueCall } from '../lib/imageUtils';
import {
  BLUEPRINT_LIMITS,
  formatDateId,
  formatTimeId,
  getTodayDateKey,
  parseStructuredQrPayload,
} from '../lib/validation';
import type {
  ExtractedLabelResult,
  PenjaminType,
  QueueEntry,
  QueueEntryDraft,
  ScanMode,
  ServiceType,
  SourceMethod,
} from '../types/queue';

interface ScannerWorkspaceProps {
  activeDate: string;
  onDateChange: (dateKey: string) => void;
  entries: QueueEntry[];
  saving: boolean;
  onCreateTicket: (draft: QueueEntryDraft) => Promise<QueueEntry>;
  onUpdateStatus: (entryId: string, status: 'Dipanggil' | 'Selesai' | 'Batal') => Promise<void>;
  onOpenTicket: (entry: QueueEntry) => void;
  onGoToRecap: () => void;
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

const INITIAL_FORM = (dateKey: string) => ({
  dateKey,
  serviceType: 'Non-Racikan' as ServiceType,
  noRm: '',
  namaPasien: '',
  tanggalLahir: '',
  poliUnit: '',
  jenisPenjamin: 'BPJS' as PenjaminType,
  rawBarcode: '',
  sourceMethod: 'upload_foto' as SourceMethod,
  catatan: '',
});

export function ScannerWorkspace({
  activeDate,
  onDateChange,
  entries,
  saving,
  onCreateTicket,
  onUpdateStatus,
  onOpenTicket,
  onGoToRecap,
}: ScannerWorkspaceProps) {
  const [scanMode, setScanMode] = useState<ScanMode>('upload');
  const [autoIssue, setAutoIssue] = useState<boolean>(true);
  const [form, setForm] = useState<QueueEntryDraft>(() => INITIAL_FORM(activeDate));
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [analysisStatus, setAnalysisStatus] = useState<string>('');
  const [extractionNote, setExtractionNote] = useState<{ text: string; confidence?: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successTicket, setSuccessTicket] = useState<QueueEntry | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Camera scanner state
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const html5QrRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scanLockRef = useRef<boolean>(false);

  // Keep form dateKey synced when global activeDate changes
  useEffect(() => {
    setForm((prev) => ({ ...prev, dateKey: activeDate }));
  }, [activeDate]);

  const stopCamera = useCallback(async () => {
    const instance = html5QrRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // Ignore teardown errors
      }
      html5QrRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (scanMode !== 'camera') {
      void stopCamera();
    }
    return () => {
      void stopCamera();
    };
  }, [scanMode, stopCamera]);

  const resetForm = useCallback(
    (method?: SourceMethod) => {
      setForm({
        ...INITIAL_FORM(activeDate),
        sourceMethod: method ?? (scanMode === 'camera' ? 'scan_qr' : scanMode === 'manual' ? 'manual' : 'upload_foto'),
      });
      setUploadedPreview(null);
      setExtractionNote(null);
      setErrorMsg(null);
      setSuccessTicket(null);
      setAnalysisStatus('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [activeDate, scanMode],
  );

  const tryDecodeFileLocally = async (file: File): Promise<string> => {
    const tempId = 'temp-file-qr-decoder';
    let container = document.getElementById(tempId);
    if (!container) {
      container = document.createElement('div');
      container.id = tempId;
      container.style.display = 'none';
      document.body.appendChild(container);
    }

    const decoder = new Html5Qrcode(tempId, { formatsToSupport: SUPPORTED_FORMATS, verbose: false });
    try {
      const decodedText = await decoder.scanFile(file, false);
      return decodedText?.trim() || '';
    } catch {
      return '';
    } finally {
      try {
        decoder.clear();
      } catch {
        // Ignore clear errors
      }
    }
  };

  const submitDraftTicket = useCallback(
    async (draft: QueueEntryDraft) => {
      setErrorMsg(null);
      const created = await onCreateTicket(draft);
      playBeep('success');
      setSuccessTicket(created);
      if (draft.dateKey !== activeDate) {
        onDateChange(draft.dateKey);
      }
    },
    [activeDate, onCreateTicket, onDateChange],
  );

  const processUploadedFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Pilih file foto berformat JPG, PNG, atau WEBP.');
      return;
    }

    setErrorMsg(null);
    setSuccessTicket(null);
    setExtractionNote(null);
    setAnalyzing(true);
    setAnalysisStatus('Membaca kode QR / barcode pada foto...');

    try {
      const [compressed, localBarcode] = await Promise.all([
        compressImageForOcr(file),
        tryDecodeFileLocally(file),
      ]);

      setUploadedPreview(compressed.dataUrl);
      const parsedLocal = parseStructuredQrPayload(localBarcode);

      setAnalysisStatus('Mengekstrak nama pasien & nomor RM dari label...');

      let ocrResult: ExtractedLabelResult | null = null;
      let ocrWarning = '';

      try {
        const res = await fetch('/api/extract-label', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: compressed.base64,
            mimeType: compressed.mimeType,
            rawBarcodeHint: localBarcode,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          ocrWarning = data?.error || 'Pembacaan teks otomatis gagal.';
        } else {
          ocrResult = data as ExtractedLabelResult;
        }
      } catch {
        ocrWarning = 'Koneksi ke layanan pembaca label gagal. Periksa atau lengkapi data secara manual.';
      }

      const mergedDate =
        ocrResult?.tanggalLabel || parsedLocal.tanggalLabel || activeDate || getTodayDateKey();

      const mergedDraft: QueueEntryDraft = {
        dateKey: mergedDate,
        serviceType:
          ocrResult?.jenisLayanan && ocrResult.jenisLayanan !== 'Non-Racikan'
            ? ocrResult.jenisLayanan
            : parsedLocal.jenisLayanan || 'Non-Racikan',
        noRm: ocrResult?.noRm || parsedLocal.noRm || localBarcode || '',
        namaPasien: ocrResult?.namaPasien || parsedLocal.namaPasien || '',
        tanggalLahir: ocrResult?.tanggalLahir || parsedLocal.tanggalLahir || '',
        poliUnit: ocrResult?.poliUnit || parsedLocal.poliUnit || '',
        jenisPenjamin:
          ocrResult?.jenisPenjamin && ocrResult.jenisPenjamin !== 'Tidak Diketahui'
            ? ocrResult.jenisPenjamin
            : parsedLocal.jenisPenjamin !== 'Tidak Diketahui'
              ? parsedLocal.jenisPenjamin
              : 'BPJS',
        rawBarcode: localBarcode || ocrResult?.rawBarcode || '',
        sourceMethod: 'upload_foto',
        catatan: ocrResult?.catatan || '',
      };

      setForm(mergedDraft);

      if (ocrResult) {
        setExtractionNote({
          text:
            ocrResult.catatan ||
            (localBarcode
              ? `Barcode terbaca (${localBarcode}) dan teks label pasien berhasil diekstrak.`
              : 'Data pasien berhasil diekstrak dari foto label.'),
          confidence: ocrResult.confidence,
        });
      } else if (localBarcode) {
        setExtractionNote({
          text: `Kode barcode berhasil dibaca: ${localBarcode}. ${ocrWarning}`,
          confidence: 'sedang',
        });
      } else {
        setErrorMsg(ocrWarning || 'Teks dan barcode tidak terbaca jelas. Silakan unggah foto lebih terang atau isi manual.');
      }

      // Auto-generate queue number immediately if enabled and required fields were extracted
      if (autoIssue && mergedDraft.noRm.trim() && mergedDraft.namaPasien.trim()) {
        setAnalysisStatus('Merekap data & membuat nomor antrian otomatis...');
        await submitDraftTicket(mergedDraft);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses foto barcode.');
    } finally {
      setAnalyzing(false);
      setAnalysisStatus('');
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processUploadedFile(file);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processUploadedFile(file);
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    setErrorMsg(null);
    setSuccessTicket(null);

    try {
      await stopCamera();
      const readerEl = document.getElementById('qr-reader');
      if (!readerEl) {
        setCameraError('Area kamera belum siap. Coba muat ulang tab Scan Kamera QR.');
        return;
      }

      const instance = new Html5Qrcode('qr-reader', {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      html5QrRef.current = instance;

      await instance.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 240, height: 240 },
          aspectRatio: 1.333,
        },
        async (decodedText) => {
          if (scanLockRef.current) return;
          scanLockRef.current = true;
          playBeep('success');

          const parsed = parseStructuredQrPayload(decodedText);
          const nextDraft: QueueEntryDraft = {
            dateKey: parsed.tanggalLabel || activeDate,
            serviceType: parsed.jenisLayanan || 'Non-Racikan',
            noRm: parsed.noRm || decodedText.trim().slice(0, BLUEPRINT_LIMITS.noRmMaxLength),
            namaPasien: parsed.namaPasien || '',
            tanggalLahir: parsed.tanggalLahir || '',
            poliUnit: parsed.poliUnit || '',
            jenisPenjamin:
              parsed.jenisPenjamin !== 'Tidak Diketahui' ? parsed.jenisPenjamin : 'BPJS',
            rawBarcode: parsed.rawBarcode,
            sourceMethod: 'scan_qr',
            catatan: parsed.namaPasien
              ? 'Data otomatis terbaca dari QR code.'
              : 'Kode barcode terbaca. Lengkapi nama pasien lalu buat antrian.',
          };

          setForm(nextDraft);
          setExtractionNote({
            text: nextDraft.catatan,
            confidence: nextDraft.namaPasien ? 'tinggi' : 'sedang',
          });

          await stopCamera();

          if (autoIssue && nextDraft.noRm.trim() && nextDraft.namaPasien.trim()) {
            try {
              await submitDraftTicket(nextDraft);
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat antrian.');
            }
          }

          setTimeout(() => {
            scanLockRef.current = false;
          }, 1200);
        },
        () => {
          // Per-frame decode miss is normal; ignore silently
        },
      );

      setCameraActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
        setCameraError(
          'Izin kamera ditolak oleh browser. Aktifkan izin kamera pada bilah alamat, atau gunakan tab Upload Foto Barcode.',
        );
      } else {
        setCameraError(
          'Kamera tidak ditemukan atau sedang dipakai aplikasi lain. Gunakan tab Upload Foto Barcode.',
        );
      }
      setCameraActive(false);
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await submitDraftTicket(form);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan nomor antrian.');
    }
  };

  const recentEntries = entries.slice(0, 6);

  return (
    <div className="space-y-8">
      {/* Mode toolbar + auto-issue toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start" role="tablist" aria-label="Metode input pasien">
          <button
            type="button"
            role="tab"
            aria-selected={scanMode === 'upload'}
            onClick={() => {
              setScanMode('upload');
              setForm((p) => ({ ...p, sourceMethod: 'upload_foto' }));
              setErrorMsg(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              scanMode === 'upload'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Foto Barcode
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scanMode === 'camera'}
            onClick={() => {
              setScanMode('camera');
              setForm((p) => ({ ...p, sourceMethod: 'scan_qr' }));
              setErrorMsg(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              scanMode === 'camera'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Scan Kamera QR
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scanMode === 'manual'}
            onClick={() => {
              setScanMode('manual');
              setForm((p) => ({ ...p, sourceMethod: 'manual' }));
              setErrorMsg(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              scanMode === 'manual'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ScanLine className="w-3.5 h-3.5" />
            Input Manual
          </button>
        </div>

        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoIssue}
            onChange={(e) => setAutoIssue(e.target.checked)}
            className="w-4 h-4 accent-teal-700 rounded border-slate-300"
          />
          <span className="text-xs font-medium text-slate-700">
            Buat antrian otomatis setelah data terbaca
          </span>
        </label>
      </div>

      {/* Main 2-column split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left pane: Scanner / Uploader */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          {scanMode === 'upload' && (
            <div className="flex-1 flex flex-col gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Upload Foto Barcode / Label</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Unggah foto stiker pasien, gelang RM, atau lembar resep. Nama pasien, nomor RM,
                  dan tanggal otomatis terekap ke sistem.
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="sr-only"
                id="barcode-photo-input"
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => !analyzing && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex-1 min-h-[260px] rounded-xl border border-dashed transition-colors flex flex-col items-center justify-center p-6 text-center cursor-pointer ${
                  isDragging
                    ? 'border-teal-600 bg-teal-50/60'
                    : 'border-slate-300 bg-slate-50/60 hover:bg-slate-50 hover:border-teal-600/70'
                }`}
              >
                {analyzing ? (
                  <div className="space-y-3">
                    <Loader2 className="w-8 h-8 text-teal-700 mx-auto animate-spin" />
                    <p className="text-sm font-medium text-slate-900">{analysisStatus}</p>
                    <p className="text-xs text-slate-500">Mohon tunggu beberapa detik...</p>
                  </div>
                ) : uploadedPreview ? (
                  <div className="w-full space-y-3">
                    <img
                      src={uploadedPreview}
                      alt="Pratinjau foto barcode pasien"
                      className="max-h-52 mx-auto rounded-lg object-contain border border-slate-200 bg-white"
                    />
                    <p className="text-xs font-medium text-teal-700">
                      Klik atau seret foto lain untuk memindai pasien berikutnya
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="w-12 h-12 mx-auto rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
                      <Upload className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Pilih atau seret foto barcode ke sini
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        Mendukung JPG, PNG, WEBP · Maks. 6 MB
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-teal-400 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  Pilih Foto Barcode
                </button>
                {uploadedPreview && (
                  <button
                    type="button"
                    onClick={() => resetForm('upload_foto')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Bersihkan
                  </button>
                )}
              </div>
            </div>
          )}

          {scanMode === 'camera' && (
            <div className="flex-1 flex flex-col gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Scan QR Code / Barcode Kamera</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Arahkan QR code pasien, gelang RM, atau barcode resep tepat di dalam bingkai kamera.
                </p>
              </div>

              <div className="flex-1 min-h-[260px] rounded-xl bg-slate-950/95 overflow-hidden relative flex items-center justify-center p-3">
                <div id="qr-reader" className="w-full" />
                {!cameraActive && !cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white/90">
                    <Camera className="w-10 h-10 text-teal-400 mb-3" />
                    <p className="text-sm font-medium">Kamera belum diaktifkan</p>
                    <p className="text-xs text-slate-400 mt-1 max-w-xs">
                      Klik tombol Aktifkan Kamera untuk mulai memindai QR code atau barcode.
                    </p>
                  </div>
                )}
                {cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-900 text-white">
                    <CameraOff className="w-9 h-9 text-rose-400 mb-3" />
                    <p className="text-xs text-slate-200 max-w-sm leading-relaxed">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => setScanMode('upload')}
                      className="mt-4 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-600 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Beralih ke Upload Foto
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3">
                {!cameraActive ? (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4" />
                    Aktifkan Kamera
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void stopCamera()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <CameraOff className="w-4 h-4" />
                    Hentikan Kamera
                  </button>
                )}
                <span className="text-xs text-slate-500">
                  Format: QR · Code 128 · Code 39 · EAN-13
                </span>
              </div>
            </div>
          )}

          {scanMode === 'manual' && (
            <div className="flex-1 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <h2 className="text-base font-semibold text-slate-900">Input Data Manual</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Gunakan mode ini jika barcode rusak atau tidak terbaca oleh kamera. Isi Nomor RM,
                  Nama Pasien, dan jenis layanan pada formulir di samping untuk langsung menerbitkan
                  nomor antrian harian.
                </p>
                <div className="pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-600">
                  <p className="font-semibold text-slate-800">Penomoran Seri Antrian Otomatis:</p>
                  <p>
                    <span className="font-mono font-semibold text-slate-900">A-001</span> · Non-Racikan (resep jadi)
                  </p>
                  <p>
                    <span className="font-mono font-semibold text-slate-900">R-001</span> · Racikan (puyer / kapsul racik)
                  </p>
                  <p>
                    <span className="font-mono font-semibold text-slate-900">P-001</span> · Prioritas (IGD / cito / lansia)
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-500">
                Setiap pergantian tanggal, nomor urut otomatis dimulai kembali dari 001.
              </p>
            </div>
          )}
        </div>

        {/* Right pane: Confirmation Form OR Newly Issued Ticket */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          {successTicket ? (
            <div className="flex-1 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center gap-2 text-emerald-700 text-xs font-semibold mb-3">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Antrian berhasil dibuat &amp; terekap per tanggal</span>
                </div>

                <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/50 flex flex-col sm:flex-row items-center gap-6">
                  <div className="text-center sm:text-left flex-1">
                    <p className="text-xs text-slate-500">{successTicket.serviceType}</p>
                    <p className="font-mono text-5xl font-bold text-slate-900 tracking-tight tabular-nums mt-1">
                      {successTicket.queueNumber}
                    </p>
                    <div className="mt-4 space-y-1 text-xs">
                      <p className="font-semibold text-slate-900 text-sm">
                        {successTicket.namaPasien}
                      </p>
                      <p className="text-slate-600">
                        No. RM:{' '}
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {successTicket.noRm}
                        </span>
                      </p>
                      <p className="text-slate-500">
                        {formatDateId(successTicket.dateKey)}
                        {successTicket.poliUnit ? ` · ${successTicket.poliUnit}` : ''}
                      </p>
                      <p className="text-slate-500">
                        Penjamin: {successTicket.jenisPenjamin}
                      </p>
                    </div>
                  </div>
                  <div className="p-2.5 bg-white border border-slate-200 rounded-lg shrink-0">
                    <QRCodeSVG
                      value={JSON.stringify({
                        antrian: successTicket.queueNumber,
                        tgl: successTicket.dateKey,
                        rm: successTicket.noRm,
                        nama: successTicket.namaPasien,
                      })}
                      size={112}
                      level="M"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenTicket(successTicket)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Printer className="w-4 h-4" />
                  Cetak Tiket
                </button>
                <button
                  type="button"
                  onClick={() => resetForm()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  Scan Pasien Berikutnya
                </button>
                <button
                  type="button"
                  onClick={onGoToRecap}
                  className="text-xs font-medium text-teal-700 hover:text-teal-900 px-2 py-2 whitespace-nowrap"
                >
                  Lihat Rekap Harian
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleManualSubmit} className="flex-1 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Data Pasien &amp; Nomor RM</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Terisi otomatis dari hasil scan QR atau foto barcode.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                  {form.dateKey}
                </span>
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {extractionNote && (
                <div className="p-3 bg-teal-50/70 border border-teal-200/80 rounded-lg text-xs text-teal-900">
                  <span>{extractionNote.text}</span>
                  {extractionNote.confidence && (
                    <span className="text-teal-700"> · Kejelasan: {extractionNote.confidence}</span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="field-no-rm" className="block text-xs font-medium text-slate-700 mb-1">
                    Nomor RM <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="field-no-rm"
                    type="text"
                    required
                    maxLength={BLUEPRINT_LIMITS.noRmMaxLength}
                    value={form.noRm}
                    onChange={(e) => setForm((p) => ({ ...p, noRm: e.target.value }))}
                    placeholder="Contoh: 00-12-34-56"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 placeholder:font-sans tabular-nums"
                  />
                </div>

                <div>
                  <label htmlFor="field-date" className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Rekap <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="field-date"
                    type="date"
                    required
                    value={form.dateKey}
                    onChange={(e) => setForm((p) => ({ ...p, dateKey: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 tabular-nums"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="field-nama" className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Pasien <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="field-nama"
                    type="text"
                    required
                    maxLength={BLUEPRINT_LIMITS.namaPasienMaxLength}
                    value={form.namaPasien}
                    onChange={(e) => setForm((p) => ({ ...p, namaPasien: e.target.value }))}
                    placeholder="Nama lengkap pasien"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400"
                  />
                </div>

                <div>
                  <label htmlFor="field-layanan" className="block text-xs font-medium text-slate-700 mb-1">
                    Jenis Layanan
                  </label>
                  <select
                    id="field-layanan"
                    value={form.serviceType}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, serviceType: e.target.value as ServiceType }))
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
                  >
                    <option value="Non-Racikan">Non-Racikan (Seri A)</option>
                    <option value="Racikan">Racikan (Seri R)</option>
                    <option value="Prioritas">Prioritas (Seri P)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="field-penjamin" className="block text-xs font-medium text-slate-700 mb-1">
                    Penjamin
                  </label>
                  <select
                    id="field-penjamin"
                    value={form.jenisPenjamin}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, jenisPenjamin: e.target.value as PenjaminType }))
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
                  >
                    <option value="BPJS">BPJS</option>
                    <option value="Umum">Umum</option>
                    <option value="Asuransi">Asuransi</option>
                    <option value="Tidak Diketahui">Tidak Diketahui</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="field-poli" className="block text-xs font-medium text-slate-700 mb-1">
                    Poli / Unit
                  </label>
                  <input
                    id="field-poli"
                    type="text"
                    maxLength={BLUEPRINT_LIMITS.poliUnitMaxLength}
                    value={form.poliUnit}
                    onChange={(e) => setForm((p) => ({ ...p, poliUnit: e.target.value }))}
                    placeholder="Poli Dalam, IGD, dll."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400"
                  />
                </div>

                <div>
                  <label htmlFor="field-dob" className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Lahir
                  </label>
                  <input
                    id="field-dob"
                    type="text"
                    maxLength={BLUEPRINT_LIMITS.tanggalLahirMaxLength}
                    value={form.tanggalLahir}
                    onChange={(e) => setForm((p) => ({ ...p, tanggalLahir: e.target.value }))}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400"
                  />
                </div>
              </div>

              {form.rawBarcode && (
                <p className="text-xs text-slate-500 truncate">
                  Kode barcode terbaca:{' '}
                  <span className="font-mono text-slate-700">{form.rawBarcode}</span>
                </p>
              )}

              <div className="mt-auto pt-2 flex items-center gap-3">
                <button
                  type="submit"
                  disabled={saving || analyzing}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-teal-400 rounded-lg transition-colors whitespace-nowrap"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Menyimpan...
                    </>
                  ) : (
                    'Buat Nomor Antrian'
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => resetForm()}
                  className="min-h-[42px] px-4 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  Reset
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Recent entries live preview */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 flex items-center justify-between gap-4 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Antrian Terbaru · {formatDateId(activeDate)}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {entries.length} pasien terekap pada tanggal ini
            </p>
          </div>
          {entries.length > 0 && (
            <button
              type="button"
              onClick={onGoToRecap}
              className="text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
            >
              Lihat semua rekap
            </button>
          )}
        </div>

        {recentEntries.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              Belum ada antrian pada tanggal {formatDateId(activeDate)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Upload foto barcode atau scan QR code pasien untuk membuat nomor antrian pertama hari ini.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4 whitespace-nowrap">Antrian</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Waktu</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">No. RM</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Nama Pasien</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Layanan</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Sumber</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {recentEntries.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-4 font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {item.queueNumber}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {formatTimeId(item.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-800 tabular-nums whitespace-nowrap">
                      {item.noRm}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 max-w-[200px] truncate">
                      {item.namaPasien}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {item.serviceType}
                    </td>
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                      {item.sourceMethod === 'upload_foto'
                        ? 'Upload Foto'
                        : item.sourceMethod === 'scan_qr'
                          ? 'Scan QR'
                          : 'Manual'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-medium">
                      <span
                        className={
                          item.status === 'Selesai'
                            ? 'text-emerald-700'
                            : item.status === 'Dipanggil'
                              ? 'text-amber-700'
                              : item.status === 'Batal'
                                ? 'text-rose-700'
                                : 'text-slate-600'
                        }
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {(item.status === 'Menunggu' || item.status === 'Dipanggil') && (
                          <button
                            type="button"
                            onClick={() => {
                              playBeep('call');
                              speakQueueCall(item.queueNumber, item.namaPasien);
                              void onUpdateStatus(item.id, 'Dipanggil');
                            }}
                            className="p-1.5 text-amber-700 hover:bg-amber-50 rounded-md transition-colors"
                            title="Panggil antrian"
                            aria-label={`Panggil ${item.queueNumber}`}
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {(item.status === 'Menunggu' || item.status === 'Dipanggil') && (
                          <button
                            type="button"
                            onClick={() => void onUpdateStatus(item.id, 'Selesai')}
                            className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors"
                            title="Tandai selesai"
                            aria-label={`Selesai ${item.queueNumber}`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenTicket(item)}
                          className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
                          title="Cetak tiket"
                          aria-label={`Tiket ${item.queueNumber}`}
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
