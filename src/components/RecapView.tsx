import { useMemo, useState } from 'react';
import { Download, Printer, Search, Calendar } from 'lucide-react';
import {
  buildCsvContent,
  formatDateId,
  formatShortDateId,
  formatTimeId,
  getTodayDateKey,
} from '../lib/validation';
import type { QueueDaySummary, QueueEntry } from '../types/queue';

interface RecapViewProps {
  activeDate: string;
  onDateChange: (dateKey: string) => void;
  entries: QueueEntry[];
  daysIndex: QueueDaySummary[];
  loading: boolean;
  onOpenTicket: (entry: QueueEntry) => void;
  onGoToScanner: () => void;
}

export function RecapView({
  activeDate,
  onDateChange,
  entries,
  daysIndex,
  loading,
  onOpenTicket,
  onGoToScanner,
}: RecapViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'semua' | 'upload_foto' | 'scan_qr' | 'manual'>('semua');

  const summary = useMemo(() => {
    const uniqueRm = new Set<string>();
    let nonRacikan = 0;
    let racikan = 0;
    let prioritas = 0;
    let bpjs = 0;
    let umum = 0;

    for (const e of entries) {
      if (e.noRm) uniqueRm.add(e.noRm.replace(/[^0-9A-Za-z]/g, '').toUpperCase());
      if (e.serviceType === 'Racikan') racikan += 1;
      else if (e.serviceType === 'Prioritas') prioritas += 1;
      else nonRacikan += 1;
      if (e.jenisPenjamin === 'BPJS') bpjs += 1;
      if (e.jenisPenjamin === 'Umum') umum += 1;
    }

    return {
      total: entries.length,
      uniqueRm: uniqueRm.size,
      nonRacikan,
      racikan,
      prioritas,
      bpjs,
      umum,
    };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (sourceFilter !== 'semua' && e.sourceMethod !== sourceFilter) return false;
      if (q) {
        const hay = `${e.queueNumber} ${e.noRm} ${e.namaPasien} ${e.poliUnit} ${e.rawBarcode} ${e.jenisPenjamin}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, sourceFilter, searchQuery]);

  const handleExportCsv = () => {
    const csv = buildCsvContent(
      filteredEntries.map((e) => ({
        queueNumber: e.queueNumber,
        dateKey: e.dateKey,
        waktu: formatTimeId(e.createdAt),
        noRm: e.noRm,
        namaPasien: e.namaPasien,
        tanggalLahir: e.tanggalLahir,
        poliUnit: e.poliUnit,
        jenisPenjamin: e.jenisPenjamin,
        serviceType: e.serviceType,
        sourceMethod: e.sourceMethod,
        rawBarcode: e.rawBarcode,
        status: e.status,
        catatan: e.catatan,
      })),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rekap-farmasi-${activeDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const today = getTodayDateKey();

  return (
    <div className="space-y-6">
      {/* Saved dates strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Arsip Rekap Per Tanggal</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih tanggal untuk membuka rekap data pasien dan nomor RM pada hari tersebut.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={activeDate}
              onChange={(e) => e.target.value && onDateChange(e.target.value)}
              aria-label="Pilih tanggal rekap"
              className="px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 tabular-nums"
            />
            {activeDate !== today && (
              <button
                type="button"
                onClick={() => onDateChange(today)}
                className="px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap"
              >
                Hari Ini
              </button>
            )}
          </div>
        </div>

        {daysIndex.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {daysIndex.map((day) => {
              const selected = day.dateKey === activeDate;
              return (
                <button
                  key={day.dateKey}
                  type="button"
                  onClick={() => onDateChange(day.dateKey)}
                  className={`inline-flex items-center gap-2 px-3 py-2 text-xs rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    selected
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span className="font-medium">{formatShortDateId(day.dateKey)}</span>
                  <span className={`font-mono tabular-nums ${selected ? 'text-teal-100' : 'text-slate-500'}`}>
                    {day.totalCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Recap metrics bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 grid grid-cols-2 md:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="py-2 md:py-0 md:pr-4">
          <p className="text-xs text-slate-500">Total Pasien</p>
          <p className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-0.5">{summary.total}</p>
        </div>
        <div className="py-2 md:py-0 md:px-4">
          <p className="text-xs text-slate-500">Nomor RM Unik</p>
          <p className="font-mono text-xl font-bold text-teal-700 tabular-nums mt-0.5">{summary.uniqueRm}</p>
        </div>
        <div className="py-2 md:py-0 md:px-4">
          <p className="text-xs text-slate-500">Non-Racikan</p>
          <p className="font-mono text-xl font-bold text-slate-800 tabular-nums mt-0.5">{summary.nonRacikan}</p>
        </div>
        <div className="py-2 md:py-0 md:px-4">
          <p className="text-xs text-slate-500">Racikan</p>
          <p className="font-mono text-xl font-bold text-slate-800 tabular-nums mt-0.5">{summary.racikan}</p>
        </div>
        <div className="py-2 md:py-0 md:px-4">
          <p className="text-xs text-slate-500">Prioritas</p>
          <p className="font-mono text-xl font-bold text-slate-800 tabular-nums mt-0.5">{summary.prioritas}</p>
        </div>
        <div className="py-2 md:py-0 md:pl-4">
          <p className="text-xs text-slate-500">BPJS / Umum</p>
          <p className="font-mono text-xl font-bold text-slate-800 tabular-nums mt-0.5">
            {summary.bpjs} / {summary.umum}
          </p>
        </div>
      </div>

      {/* Main recap table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print-report">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Rekap Pasien &amp; Nomor RM · {formatDateId(activeDate)}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Menampilkan {filteredEntries.length} dari {entries.length} entri terekap
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 no-print">
            <select
              value={sourceFilter}
              onChange={(e) =>
                setSourceFilter(e.target.value as 'semua' | 'upload_foto' | 'scan_qr' | 'manual')
              }
              aria-label="Filter sumber input"
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700"
            >
              <option value="semua">Semua Sumber</option>
              <option value="upload_foto">Upload Foto Barcode</option>
              <option value="scan_qr">Scan Kamera QR</option>
              <option value="manual">Input Manual</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari No. RM / Nama..."
                className="w-48 pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400"
              />
            </div>

            <button
              type="button"
              disabled={filteredEntries.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor CSV
            </button>

            <button
              type="button"
              disabled={filteredEntries.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-9 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              Belum ada rekap pasien pada {formatDateId(activeDate)}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Setiap foto barcode yang diunggah atau QR code yang dipindai akan otomatis tercatat
              di tabel rekap ini sesuai tanggalnya.
            </p>
            <button
              type="button"
              onClick={onGoToScanner}
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap no-print"
            >
              Mulai Scan / Upload Barcode
            </button>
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
                  <th className="py-2.5 px-4 whitespace-nowrap">Tgl. Lahir</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Poli / Unit</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Penjamin</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Layanan</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Sumber</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Barcode / QR</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap no-print">Tiket</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredEntries.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-4 font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {item.queueNumber}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {formatTimeId(item.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {item.noRm}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 max-w-[190px] truncate">
                      {item.namaPasien}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {item.tanggalLahir || '-'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-[130px] truncate">
                      {item.poliUnit || '-'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {item.jenisPenjamin}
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
                    <td className="py-2.5 px-4 font-mono text-slate-500 max-w-[160px] truncate" title={item.rawBarcode}>
                      {item.rawBarcode || '-'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-semibold">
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
                    <td className="py-2.5 px-4 text-right whitespace-nowrap no-print">
                      <button
                        type="button"
                        onClick={() => onOpenTicket(item)}
                        className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
                        aria-label={`Lihat tiket ${item.queueNumber}`}
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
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
