import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Pencil,
  Printer,
  Search,
  Trash2,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { playBeep, speakQueueCall } from '../lib/imageUtils';
import { BLUEPRINT_LIMITS, formatDateId, formatTimeId } from '../lib/validation';
import type { PenjaminType, QueueEntry, QueueStatus, ServiceType } from '../types/queue';

interface QueueViewProps {
  activeDate: string;
  entries: QueueEntry[];
  loading: boolean;
  onUpdateStatus: (entryId: string, status: 'Dipanggil' | 'Selesai' | 'Batal') => Promise<void>;
  onUpdateDetails: (
    entryId: string,
    details: {
      namaPasien: string;
      noRm: string;
      tanggalLahir: string;
      poliUnit: string;
      jenisPenjamin: PenjaminType;
      catatan: string;
    },
  ) => Promise<void>;
  onDelete: (entryId: string) => Promise<void>;
  onOpenTicket: (entry: QueueEntry) => void;
  onGoToScanner: () => void;
}

export function QueueView({
  activeDate,
  entries,
  loading,
  onUpdateStatus,
  onUpdateDetails,
  onDelete,
  onOpenTicket,
  onGoToScanner,
}: QueueViewProps) {
  const [statusFilter, setStatusFilter] = useState<'Semua' | QueueStatus>('Semua');
  const [serviceFilter, setServiceFilter] = useState<'Semua' | ServiceType>('Semua');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [editingEntry, setEditingEntry] = useState<QueueEntry | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<QueueEntry | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [editForm, setEditForm] = useState({
    namaPasien: '',
    noRm: '',
    tanggalLahir: '',
    poliUnit: '',
    jenisPenjamin: 'BPJS' as PenjaminType,
    catatan: '',
  });

  const serviceCounts = useMemo(() => {
    let nonRacikan = 0;
    let racikan = 0;
    let nonRacikanWaiting = 0;
    let racikanWaiting = 0;
    for (const e of entries) {
      if (e.serviceType === 'Racikan') {
        racikan += 1;
        if (e.status === 'Menunggu') racikanWaiting += 1;
      } else if (e.serviceType === 'Non-Racikan') {
        nonRacikan += 1;
        if (e.status === 'Menunggu') nonRacikanWaiting += 1;
      }
    }
    return {
      all: entries.length,
      nonRacikan,
      racikan,
      nonRacikanWaiting,
      racikanWaiting,
    };
  }, [entries]);

  const serviceScopedEntries = useMemo(() => {
    if (serviceFilter === 'Semua') return entries;
    return entries.filter((e) => e.serviceType === serviceFilter);
  }, [entries, serviceFilter]);

  const stats = useMemo(() => {
    let waiting = 0;
    let called = 0;
    let completed = 0;
    let cancelled = 0;
    for (const e of serviceScopedEntries) {
      if (e.status === 'Menunggu') waiting += 1;
      else if (e.status === 'Dipanggil') called += 1;
      else if (e.status === 'Selesai') completed += 1;
      else if (e.status === 'Batal') cancelled += 1;
    }
    return { total: serviceScopedEntries.length, waiting, called, completed, cancelled };
  }, [serviceScopedEntries]);

  const currentCalled = useMemo(() => {
    const calledList = serviceScopedEntries.filter((e) => e.status === 'Dipanggil');
    return calledList.length > 0 ? calledList[0] : null;
  }, [serviceScopedEntries]);

  const nextWaiting = useMemo(() => {
    const waiting = serviceScopedEntries.filter((e) => e.status === 'Menunggu');
    if (waiting.length === 0) return null;
    const priorityRank = (s: ServiceType) => (s === 'Prioritas' ? 0 : 1);
    return [...waiting].sort((a, b) => {
      const rankDiff = priorityRank(a.serviceType) - priorityRank(b.serviceType);
      if (rankDiff !== 0) return rankDiff;
      const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
      return tA - tB;
    })[0];
  }, [serviceScopedEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return serviceScopedEntries.filter((e) => {
      if (statusFilter !== 'Semua' && e.status !== statusFilter) return false;
      if (q) {
        const hay = `${e.queueNumber} ${e.noRm} ${e.namaPasien} ${e.poliUnit} ${e.rawBarcode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [serviceScopedEntries, statusFilter, searchQuery]);

  const openEdit = (entry: QueueEntry) => {
    setEditingEntry(entry);
    setEditForm({
      namaPasien: entry.namaPasien,
      noRm: entry.noRm,
      tanggalLahir: entry.tanggalLahir,
      poliUnit: entry.poliUnit,
      jenisPenjamin: entry.jenisPenjamin,
      catatan: entry.catatan,
    });
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    setEditSaving(true);
    try {
      await onUpdateDetails(editingEntry.id, editForm);
      setEditingEntry(null);
    } finally {
      setEditSaving(false);
    }
  };

  const handleCallNext = async () => {
    if (!nextWaiting) return;
    playBeep('call');
    speakQueueCall(nextWaiting.queueNumber, nextWaiting.namaPasien);
    await onUpdateStatus(nextWaiting.id, 'Dipanggil');
  };

  return (
    <div className="space-y-6">
      {/* Service selector: Non-Racikan / Racikan / Semua */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start"
          role="tablist"
          aria-label="Pilih jenis antrian"
        >
          <button
            type="button"
            role="tab"
            aria-selected={serviceFilter === 'Non-Racikan'}
            onClick={() => setServiceFilter('Non-Racikan')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              serviceFilter === 'Non-Racikan'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Non-Racikan (A)</span>
            <span className="font-mono text-[11px] opacity-80 tabular-nums">
              {serviceCounts.nonRacikan}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={serviceFilter === 'Racikan'}
            onClick={() => setServiceFilter('Racikan')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              serviceFilter === 'Racikan'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Racikan (B)</span>
            <span className="font-mono text-[11px] opacity-80 tabular-nums">
              {serviceCounts.racikan}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={serviceFilter === 'Semua'}
            onClick={() => setServiceFilter('Semua')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              serviceFilter === 'Semua'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Semua</span>
            <span className="font-mono text-[11px] opacity-80 tabular-nums">
              {serviceCounts.all}
            </span>
          </button>
        </div>

        <p className="text-xs text-slate-500 tabular-nums">
          Menunggu: Non-Racikan <strong className="font-mono text-slate-800">{serviceCounts.nonRacikanWaiting}</strong>
          <span className="mx-1.5 text-slate-300">·</span>
          Racikan <strong className="font-mono text-slate-800">{serviceCounts.racikanWaiting}</strong>
        </p>
      </div>

      {/* Compact unboxed summary row */}
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="pb-3 sm:pb-0 sm:pr-6">
          <p className="text-xs text-slate-500">Total Antrian</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
            {stats.total}
          </p>
        </div>
        <div className="pb-3 sm:pb-0 sm:px-6">
          <p className="text-xs text-slate-500">Menunggu</p>
          <p className="font-mono text-2xl font-bold text-slate-700 tabular-nums mt-0.5">
            {stats.waiting}
          </p>
        </div>
        <div className="pt-3 sm:pt-0 sm:px-6">
          <p className="text-xs text-slate-500">Sedang Dipanggil</p>
          <p className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-0.5">
            {stats.called}
          </p>
        </div>
        <div className="pt-3 sm:pt-0 sm:pl-6">
          <p className="text-xs text-slate-500">Selesai</p>
          <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
            {stats.completed}
          </p>
        </div>
      </div>

      {/* Focal active call panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">
            Nomor Sedang Dipanggil · {formatDateId(activeDate)}
          </p>
          {currentCalled ? (
            <div className="flex flex-wrap items-baseline gap-4">
              <span className="font-mono text-4xl font-bold text-slate-900 tracking-tight tabular-nums">
                {currentCalled.queueNumber}
              </span>
              <div className="text-sm text-slate-700">
                <span className="font-semibold text-slate-900">{currentCalled.namaPasien}</span>
                <span className="mx-2 text-slate-300">·</span>
                <span className="font-mono text-xs text-slate-600 tabular-nums">
                  RM {currentCalled.noRm}
                </span>
                <span className="mx-2 text-slate-300">·</span>
                <span className="text-xs text-slate-600">{currentCalled.serviceType}</span>
              </div>
            </div>
          ) : (
            <p className="text-base font-medium text-slate-600 pt-1">
              Belum ada nomor yang sedang dipanggil.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {currentCalled && (
            <>
              <button
                type="button"
                onClick={() => {
                  playBeep('call');
                  speakQueueCall(currentCalled.queueNumber, currentCalled.namaPasien);
                  void onUpdateStatus(currentCalled.id, 'Dipanggil');
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Volume2 className="w-4 h-4" />
                Panggil Ulang
              </button>
              <button
                type="button"
                onClick={() => void onUpdateStatus(currentCalled.id, 'Selesai')}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                Tandai Selesai
              </button>
            </>
          )}
          <button
            type="button"
            disabled={!nextWaiting}
            onClick={() => void handleCallNext()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap"
          >
            <Volume2 className="w-4 h-4" />
            {nextWaiting ? `Panggil Berikutnya (${nextWaiting.queueNumber})` : 'Tidak Ada Antrian Menunggu'}
          </button>
        </div>
      </div>

      {/* Filters & table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(['Semua', 'Menunggu', 'Dipanggil', 'Selesai', 'Batal'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, RM, antrian..."
                className="w-full sm:w-60 pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              {entries.length === 0
                ? `Belum ada data antrian pada ${formatDateId(activeDate)}`
                : 'Tidak ada data yang cocok dengan filter pencarian.'}
            </p>
            {entries.length === 0 && (
              <button
                type="button"
                onClick={onGoToScanner}
                className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
              >
                Scan QR / Upload Foto Barcode
              </button>
            )}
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
                  <th className="py-2.5 px-4 whitespace-nowrap">Poli / Unit</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Penjamin</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Layanan</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredEntries.map((item) => {
                  const isTerminal = item.status === 'Selesai' || item.status === 'Batal';
                  return (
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
                      <td className="py-2.5 px-4 font-medium text-slate-900 max-w-[210px] truncate">
                        {item.namaPasien}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 max-w-[140px] truncate">
                        {item.poliUnit || '-'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {item.jenisPenjamin}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {item.serviceType}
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
                          {item.calledCount > 0 && item.status === 'Dipanggil' ? ` (${item.calledCount}x)` : ''}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {!isTerminal && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  playBeep('call');
                                  speakQueueCall(item.queueNumber, item.namaPasien);
                                  void onUpdateStatus(item.id, 'Dipanggil');
                                }}
                                className="p-1.5 text-amber-700 hover:bg-amber-50 rounded-md transition-colors"
                                title="Panggil"
                                aria-label={`Panggil ${item.queueNumber}`}
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onUpdateStatus(item.id, 'Selesai')}
                                className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors"
                                title="Selesai"
                                aria-label={`Selesai ${item.queueNumber}`}
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onUpdateStatus(item.id, 'Batal')}
                                className="p-1.5 text-rose-700 hover:bg-rose-50 rounded-md transition-colors"
                                title="Batalkan"
                                aria-label={`Batalkan ${item.queueNumber}`}
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(item)}
                                className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
                                title="Edit data pasien"
                                aria-label={`Edit ${item.queueNumber}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </>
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
                          <button
                            type="button"
                            onClick={() => setDeletingEntry(item)}
                            className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-md transition-colors"
                            title="Hapus entri"
                            aria-label={`Hapus ${item.queueNumber}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {editingEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditingEntry(null)}
        >
          <div
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                Ubah Data Antrian {editingEntry.queueNumber}
              </h3>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nomor RM</label>
                <input
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.noRmMaxLength}
                  value={editForm.noRm}
                  onChange={(e) => setEditForm((p) => ({ ...p, noRm: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Pasien</label>
                <input
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.namaPasienMaxLength}
                  value={editForm.namaPasien}
                  onChange={(e) => setEditForm((p) => ({ ...p, namaPasien: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Poli / Unit</label>
                  <input
                    type="text"
                    maxLength={BLUEPRINT_LIMITS.poliUnitMaxLength}
                    value={editForm.poliUnit}
                    onChange={(e) => setEditForm((p) => ({ ...p, poliUnit: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Penjamin</label>
                  <select
                    value={editForm.jenisPenjamin}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, jenisPenjamin: e.target.value as PenjaminType }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="BPJS">BPJS</option>
                    <option value="Umum">Umum</option>
                    <option value="Asuransi">Asuransi</option>
                    <option value="Tidak Diketahui">Tidak Diketahui</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Lahir</label>
                <input
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.tanggalLahirMaxLength}
                  value={editForm.tanggalLahir}
                  onChange={(e) => setEditForm((p) => ({ ...p, tanggalLahir: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Catatan</label>
                <textarea
                  rows={2}
                  maxLength={BLUEPRINT_LIMITS.catatanMaxLength}
                  value={editForm.catatan}
                  onChange={(e) => setEditForm((p) => ({ ...p, catatan: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg resize-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-teal-400 rounded-lg"
                >
                  {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deletingEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setDeletingEntry(null)}
        >
          <div
            className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-slate-900">
              Hapus Antrian {deletingEntry.queueNumber}?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Data pasien <strong>{deletingEntry.namaPasien}</strong> (No. RM{' '}
              <span className="font-mono">{deletingEntry.noRm}</span>) akan dihapus dari rekap
              tanggal {formatDateId(deletingEntry.dateKey)}.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingEntry(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = deletingEntry.id;
                  setDeletingEntry(null);
                  void onDelete(id);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
