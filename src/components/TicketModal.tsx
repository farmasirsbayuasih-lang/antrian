import { Printer, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { formatDateId, formatTimeId } from '../lib/validation';
import type { QueueEntry } from '../types/queue';

interface TicketModalProps {
  entry: QueueEntry | null;
  unitName?: string;
  minimal?: boolean;
  onClose: () => void;
}

export function TicketModal({
  entry,
  unitName = 'Instalasi Farmasi',
  minimal = false,
  onClose,
}: TicketModalProps) {
  if (!entry) return null;

  const qrPayload = JSON.stringify({
    antrian: entry.queueNumber,
    tgl: entry.dateKey,
    rm: entry.noRm,
    nama: entry.namaPasien,
    layanan: entry.serviceType,
  });

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={`Tiket Antrian ${entry.queueNumber}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-slate-900">Tiket Antrian</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            aria-label="Tutup dialog tiket"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="border border-dashed border-slate-300 rounded-lg p-5 text-center bg-slate-50/40">
          <p className="text-xs font-medium text-slate-600">{unitName}</p>
          {!minimal && (
            <p className="text-xs text-slate-500 mt-0.5">{formatDateId(entry.dateKey)}</p>
          )}

          <div className="my-5 py-3 border-y border-slate-200">
            <p className="text-xs text-slate-500 mb-1">
              {minimal ? 'Nomor Antrian' : entry.serviceType}
            </p>
            <p className="font-mono text-5xl font-bold tracking-tight text-slate-900 tabular-nums">
              {entry.queueNumber}
            </p>
          </div>

          {!minimal && (
            <div className="flex justify-center mb-4">
              <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                <QRCodeSVG value={qrPayload} size={132} level="M" includeMargin={false} />
              </div>
            </div>
          )}

          <div className="text-left space-y-1.5 text-xs border-t border-slate-200 pt-3">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500 shrink-0">Nama Pasien</span>
              <span className="font-semibold text-slate-900 text-right truncate">
                {entry.namaPasien}
              </span>
            </div>
            {!minimal && (
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 shrink-0">Nomor RM</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {entry.noRm}
                </span>
              </div>
            )}
            {(minimal || entry.poliUnit) && (
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 shrink-0">{minimal ? 'Poli' : 'Poli / Unit'}</span>
                <span className="text-slate-800 text-right truncate">{entry.poliUnit || '-'}</span>
              </div>
            )}
            {!minimal && (
              <>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Penjamin</span>
                  <span className="text-slate-800">{entry.jenisPenjamin}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Waktu Daftar</span>
                  <span className="font-mono text-slate-800 tabular-nums">
                    {formatTimeId(entry.createdAt)} WIB
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            Cetak Tiket
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Hidden thermal-printer ticket rendered solely during window.print()
 */
export function PrintableTicket({
  entry,
  unitName = 'Instalasi Farmasi',
  minimal = false,
}: {
  entry: QueueEntry | null;
  unitName?: string;
  minimal?: boolean;
}) {
  if (!entry) return null;
  const qrPayload = JSON.stringify({
    antrian: entry.queueNumber,
    tgl: entry.dateKey,
    rm: entry.noRm,
    nama: entry.namaPasien,
    layanan: entry.serviceType,
  });

  return (
    <div className="hidden print-only print-ticket text-center text-slate-900">
      <p className="text-xs font-semibold">{unitName}</p>
      {!minimal && (
        <p className="text-[11px] text-slate-600 mt-0.5">{formatDateId(entry.dateKey)}</p>
      )}
      <div className="my-3 py-2 border-y border-slate-400">
        <p className="text-xs">{minimal ? 'Nomor Antrian' : entry.serviceType}</p>
        <p className="font-mono text-5xl font-bold tracking-tight tabular-nums mt-1">
          {entry.queueNumber}
        </p>
      </div>
      {!minimal && (
        <div className="flex justify-center my-3">
          <QRCodeSVG value={qrPayload} size={120} level="M" includeMargin={false} />
        </div>
      )}
      <div className="text-left text-[11px] space-y-1 border-t border-slate-300 pt-2">
        <p><strong>Pasien:</strong> {entry.namaPasien}</p>
        {!minimal && <p><strong>No. RM:</strong> <span className="font-mono">{entry.noRm}</span></p>}
        {(minimal || entry.poliUnit) && <p><strong>Poli:</strong> {entry.poliUnit || '-'}</p>}
        {!minimal && (
          <>
            <p><strong>Penjamin:</strong> {entry.jenisPenjamin}</p>
            <p><strong>Waktu:</strong> <span className="font-mono">{formatTimeId(entry.createdAt)} WIB</span></p>
          </>
        )}
      </div>
      <p className="text-[10px] text-slate-600 mt-3">
        Simpan tiket ini hingga nomor Anda dipanggil.
      </p>
    </div>
  );
}
