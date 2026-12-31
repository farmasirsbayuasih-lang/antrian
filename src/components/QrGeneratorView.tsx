import { useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Printer, QrCode } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

type QrPreset = 'Non-Racikan' | 'Racikan';

interface QrGeneratorViewProps {
  onOpenPatientPanel: () => void;
}

export function QrGeneratorView({ onOpenPatientPanel }: QrGeneratorViewProps) {
  const defaultOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const [baseUrl, setBaseUrl] = useState<string>(defaultOrigin);
  const [unitTitle, setUnitTitle] = useState<string>('Instalasi Farmasi');
  const [subtitle, setSubtitle] = useState<string>(
    'Scan QR ini untuk langsung masuk ke antrian pasien, lalu lanjut scan barcode label Anda.',
  );
  const [preset, setPreset] = useState<QrPreset>('Non-Racikan');
  const [copied, setCopied] = useState(false);
  const qrWrapperRef = useRef<HTMLDivElement | null>(null);

  const targetUrl = useMemo(() => {
    const cleanBase = baseUrl.trim().replace(/\/+$/, '') || defaultOrigin;
    try {
      const url = new URL(cleanBase);
      url.searchParams.set('panel', 'pasien');
      url.searchParams.set('layanan', preset);
      if (unitTitle.trim() && unitTitle.trim() !== 'Instalasi Farmasi') {
        url.searchParams.set('unit', unitTitle.trim().slice(0, 60));
      }
      return url.toString();
    } catch {
      const params = new URLSearchParams({ panel: 'pasien', layanan: preset });
      return `${cleanBase}/?${params.toString()}`;
    }
  }, [baseUrl, defaultOrigin, preset, unitTitle]);

  const presetLabel =
    preset === 'Racikan'
      ? 'Antrian Racikan (Seri R)'
      : 'Antrian Non-Racikan (Seri A)';

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for restricted clipboard contexts
      const input = document.createElement('input');
      input.value = targetUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownloadPng = () => {
    const svgEl = qrWrapperRef.current?.querySelector('svg');
    if (!svgEl) return;

    const svgData = new XMLSerializer().serializeToString(svgEl);
    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        return;
      }

      // Clean white printable poster background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle outer border frame
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 4;
      ctx.strokeRect(48, 48, canvas.width - 96, canvas.height - 96);

      // Top teal accent bar
      ctx.fillStyle = '#0F766E';
      ctx.fillRect(48, 48, canvas.width - 96, 18);

      // Unit Title
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'center';
      ctx.font = 'bold 54px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(unitTitle.trim() || 'Instalasi Farmasi', canvas.width / 2, 185);

      // Service Preset Label
      ctx.fillStyle = '#0F766E';
      ctx.font = '600 34px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(presetLabel, canvas.width / 2, 248);

      // QR box
      const qrSize = 580;
      const qrX = (canvas.width - qrSize) / 2;
      const qrY = 320;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(qrX - 24, qrY - 24, qrSize + 48, qrSize + 48);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 3;
      ctx.strokeRect(qrX - 24, qrY - 24, qrSize + 48, qrSize + 48);
      ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

      // Wrapped instruction subtitle
      ctx.fillStyle = '#334155';
      ctx.font = '500 30px "Plus Jakarta Sans", system-ui, sans-serif';
      const words = (subtitle.trim() || 'Scan QR untuk menuju halaman antrian pasien.').split(/\s+/);
      let line = '';
      let y = 1015;
      const maxWidth = 820;
      for (const word of words) {
        const testLine = line ? `${line} ${word}` : word;
        if (ctx.measureText(testLine).width > maxWidth && line) {
          ctx.fillText(line, canvas.width / 2, y);
          line = word;
          y += 46;
        } else {
          line = testLine;
        }
      }
      if (line) {
        ctx.fillText(line, canvas.width / 2, y);
      }

      // Steps footer
      ctx.fillStyle = '#64748B';
      ctx.font = '500 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(
        '1. Scan QR   ·   2. Scan Barcode Pasien   ·   3. Pilih Racikan / Non-Racikan',
        canvas.width / 2,
        1210,
      );

      URL.revokeObjectURL(url);

      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `qr-antrian-pasien-${preset.toLowerCase()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };
    img.src = url;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Left: Configuration form */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6 no-print">
        <div className="space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Pembuatan QR Antrian Pasien
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Buat QR code untuk dipasang di meja pendaftaran atau loket. Saat discan oleh pasien,
              QR akan langsung membuka halaman <strong>Panel Pasien</strong>.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="qr-unit-title" className="block text-xs font-medium text-slate-700 mb-1">
                Judul Poster / Nama Unit
              </label>
              <input
                id="qr-unit-title"
                type="text"
                maxLength={60}
                value={unitTitle}
                onChange={(e) => setUnitTitle(e.target.value)}
                placeholder="Instalasi Farmasi"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Tujuan Layanan QR
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { id: 'Non-Racikan', label: 'Non-Racikan', desc: 'Langsung Seri A' },
                    { id: 'Racikan', label: 'Racikan', desc: 'Langsung Seri R' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreset(opt.id)}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      preset === opt.id
                        ? 'border-teal-700 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-semibold whitespace-nowrap">{opt.label}</p>
                    <p className="text-[11px] opacity-80 mt-0.5 whitespace-nowrap">{opt.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="qr-subtitle" className="block text-xs font-medium text-slate-700 mb-1">
                Instruksi Singkat untuk Pasien
              </label>
              <textarea
                id="qr-subtitle"
                rows={2}
                maxLength={140}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 resize-none"
              />
            </div>

            <div>
              <label htmlFor="qr-base-url" className="block text-xs font-medium text-slate-700 mb-1">
                Alamat Aplikasi (URL Tujuan)
              </label>
              <input
                id="qr-base-url"
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900"
              />
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <p className="text-[11px] font-medium text-slate-600">Tautan aktif di dalam QR:</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs font-mono text-slate-800 truncate">{targetUrl}</code>
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      Tersalin
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Salin
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Unduh Poster PNG
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            Cetak Poster QR
          </button>
          <button
            type="button"
            onClick={onOpenPatientPanel}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Uji Panel Pasien
          </button>
        </div>
      </div>

      {/* Right: Live Printable QR Standee Preview */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-8 flex flex-col items-center justify-center text-center print-report">
        <div className="w-full max-w-sm border border-slate-200 rounded-2xl overflow-hidden bg-white">
          <div className="h-2 bg-teal-700" />
          <div className="p-7 space-y-5">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <QrCode className="w-3.5 h-3.5 text-teal-700" />
                <span>{presetLabel}</span>
              </div>
              <h3 className="text-xl font-bold tracking-tight text-slate-900">
                {unitTitle.trim() || 'Instalasi Farmasi'}
              </h3>
            </div>

            <div className="flex justify-center">
              <div ref={qrWrapperRef} className="p-4 bg-white border border-slate-200 rounded-xl">
                <QRCodeSVG
                  value={targetUrl}
                  size={220}
                  level="H"
                  includeMargin={false}
                />
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed max-w-xs mx-auto">
              {subtitle.trim() || 'Scan QR ini untuk langsung masuk ke antrian pasien.'}
            </p>

            <p className="text-[11px] text-slate-400 pt-3 border-t border-slate-100">
              1. Scan QR · 2. Scan Barcode Pasien · 3. Pilih Racikan / Non-Racikan
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
