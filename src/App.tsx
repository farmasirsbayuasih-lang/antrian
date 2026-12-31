import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  ListOrdered,
  QrCode,
  ScanLine,
  UserRound,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PatientPanel } from './components/PatientPanel';
import { QrGeneratorView } from './components/QrGeneratorView';
import { QueueView } from './components/QueueView';
import { RecapView } from './components/RecapView';
import { ScannerWorkspace } from './components/ScannerWorkspace';
import { PrintableTicket, TicketModal } from './components/TicketModal';
import {
  deleteTicket,
  fetchQueueDaysIndex,
  issueQueueTicket,
  subscribeQueueDayEntries,
  updateTicketDetails,
  updateTicketStatus,
} from './lib/queueService';
import { formatDateId, getTodayDateKey } from './lib/validation';
import type {
  ActiveNav,
  PenjaminType,
  QueueDaySummary,
  QueueEntry,
  QueueEntryDraft,
} from './types/queue';

type PanelMode = 'pasien' | 'petugas';

interface ToastState {
  type: 'success' | 'error';
  message: string;
}

const PANEL_MODE_KEY = 'antrian_farmasi_panel_mode';

function formatUserFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw || 'Terjadi kesalahan.';
}

function getInitialPanelMode(): PanelMode {
  try {
    const param = new URLSearchParams(window.location.search).get('panel');
    if (param === 'pasien' || param === 'petugas') return param;
    const saved = localStorage.getItem(PANEL_MODE_KEY);
    if (saved === 'petugas' || saved === 'pasien') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'pasien';
}

function getInitialUrlService(): 'Non-Racikan' | 'Racikan' | undefined {
  try {
    const layanan = new URLSearchParams(window.location.search).get('layanan');
    if (layanan === 'Racikan') return 'Racikan';
    if (layanan === 'Non-Racikan') return 'Non-Racikan';
  } catch {
    // Ignore
  }
  return undefined;
}

function MainApp() {
  const [panelMode, setPanelMode] = useState<PanelMode>(getInitialPanelMode);
  const [urlServiceType] = useState<'Non-Racikan' | 'Racikan' | undefined>(getInitialUrlService);
  const [activeNav, setActiveNav] = useState<ActiveNav>('scanner');
  const [activeDate, setActiveDate] = useState<string>(getTodayDateKey);
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [daysIndex, setDaysIndex] = useState<QueueDaySummary[]>([]);
  const [savingTicket, setSavingTicket] = useState(false);
  const [ticketModalEntry, setTicketModalEntry] = useState<QueueEntry | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const switchPanel = useCallback((mode: PanelMode) => {
    setPanelMode(mode);
    try {
      localStorage.setItem(PANEL_MODE_KEY, mode);
    } catch {
      // Ignore
    }
  }, []);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshDaysIndex = useCallback(async () => {
    try {
      const list = await fetchQueueDaysIndex();
      setDaysIndex(list);
    } catch (err) {
      showToast('error', formatUserFriendlyError(err));
    }
  }, [showToast]);

  // Subscribe to selected date entries (instant + multi-tab sync)
  useEffect(() => {
    const unsub = subscribeQueueDayEntries(activeDate, (list) => {
      setEntries(list);
    });
    return unsub;
  }, [activeDate]);

  useEffect(() => {
    void refreshDaysIndex();
  }, [activeNav, activeDate, panelMode, refreshDaysIndex]);

  const handleCreateTicket = useCallback(
    async (draft: QueueEntryDraft): Promise<QueueEntry> => {
      setSavingTicket(true);
      try {
        const created = await issueQueueTicket(draft);
        showToast('success', `Antrian ${created.queueNumber} (${created.namaPasien}) berhasil direkap.`);
        void refreshDaysIndex();
        return created;
      } catch (err) {
        const message = formatUserFriendlyError(err);
        showToast('error', message);
        throw new Error(message);
      } finally {
        setSavingTicket(false);
      }
    },
    [refreshDaysIndex, showToast],
  );

  const handleUpdateStatus = useCallback(
    async (entryId: string, nextStatus: 'Dipanggil' | 'Selesai' | 'Batal') => {
      try {
        await updateTicketStatus(activeDate, entryId, nextStatus);
        showToast('success', `Status antrian diperbarui menjadi ${nextStatus}.`);
      } catch (err) {
        showToast('error', formatUserFriendlyError(err));
      }
    },
    [activeDate, showToast],
  );

  const handleUpdateDetails = useCallback(
    async (
      entryId: string,
      details: {
        namaPasien: string;
        noRm: string;
        tanggalLahir: string;
        poliUnit: string;
        jenisPenjamin: PenjaminType;
        catatan: string;
      },
    ) => {
      try {
        await updateTicketDetails(activeDate, entryId, details);
        showToast('success', 'Data pasien berhasil diperbarui.');
      } catch (err) {
        showToast('error', formatUserFriendlyError(err));
      }
    },
    [activeDate, showToast],
  );

  const handleDelete = useCallback(
    async (entryId: string) => {
      try {
        await deleteTicket(activeDate, entryId);
        showToast('success', 'Data antrian berhasil dihapus.');
        void refreshDaysIndex();
      } catch (err) {
        showToast('error', formatUserFriendlyError(err));
      }
    },
    [activeDate, refreshDaysIndex, showToast],
  );

  const renderPanelSwitch = () => (
    <div
      className="inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0"
      role="group"
      aria-label="Pilih panel"
    >
      <button
        type="button"
        onClick={() => switchPanel('pasien')}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
          panelMode === 'pasien'
            ? 'bg-white text-teal-800 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <UserRound className="w-3.5 h-3.5" />
        Panel Pasien
      </button>
      <button
        type="button"
        onClick={() => switchPanel('petugas')}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
          panelMode === 'petugas'
            ? 'bg-white text-teal-800 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <ClipboardList className="w-3.5 h-3.5" />
        Panel Petugas
      </button>
    </div>
  );

  const navItems: { id: ActiveNav; label: string; icon: typeof QrCode }[] = [
    { id: 'scanner', label: 'Scan & Buat Antrian', icon: ScanLine },
    { id: 'qr_generator', label: 'Buat QR Antrian', icon: QrCode },
    { id: 'antrian', label: 'Daftar Antrian', icon: ListOrdered },
    { id: 'rekap', label: 'Rekap Harian RM', icon: FileSpreadsheet },
  ];

  const pageTitle =
    activeNav === 'scanner'
      ? 'Scan QR & Foto Barcode'
      : activeNav === 'qr_generator'
        ? 'Buat QR Antrian Pasien'
        : activeNav === 'antrian'
          ? 'Antrian & Pemanggilan'
          : 'Rekap Harian Pasien & RM';

  const activeWaitingCount = entries.filter((e) => e.status === 'Menunggu').length;

  return (
    <>
      {panelMode === 'pasien' ? (
        <div className={`min-h-screen bg-[#F6F8F9] flex flex-col ${ticketModalEntry ? 'no-print' : ''}`}>
          <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 no-print">
            <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Antrian Farmasi
            </span>
            {renderPanelSwitch()}
          </header>

          <main className="flex-1">
            <PatientPanel
              activeDate={activeDate}
              defaultServiceType={urlServiceType}
              onTicketReady={() => {
                void refreshDaysIndex();
              }}
            />
          </main>
        </div>
      ) : (
        <div className={`min-h-screen bg-[#F6F8F9] flex flex-col lg:flex-row ${ticketModalEntry ? 'no-print' : ''}`}>
          {/* Desktop Sidebar */}
          <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 bg-white border-r border-slate-200 min-h-screen sticky top-0 h-screen no-print">
            <div className="px-6 py-5 border-b border-slate-200">
              <span className="text-base font-bold tracking-tight text-slate-900 block whitespace-nowrap">
                Antrian Farmasi
              </span>
            </div>

            <nav className="flex-1 p-3 space-y-1" aria-label="Menu utama petugas">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveNav(item.id)}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-teal-50 text-teal-800'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 truncate">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'antrian' && activeWaitingCount > 0 && (
                      <span className="font-mono text-xs text-teal-700 tabular-nums shrink-0">
                        {activeWaitingCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="p-5 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-700">Panel Petugas</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Data tersimpan lokal di perangkat ini
              </p>
            </div>
          </aside>

          {/* Main Column */}
          <div className="flex-1 min-w-0 flex flex-col">
            {/* Header */}
            <header className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-4 sticky top-0 z-20 no-print">
              <div className="flex items-center gap-3 min-w-0">
                <span className="lg:hidden text-sm font-bold text-slate-900 whitespace-nowrap shrink-0">
                  Antrian Farmasi
                </span>
                <span className="hidden lg:inline text-sm font-semibold text-slate-900 whitespace-nowrap truncate">
                  {pageTitle}
                </span>
                <span className="hidden xl:inline text-slate-300" aria-hidden="true">·</span>
                <span className="hidden xl:inline text-xs text-slate-500 whitespace-nowrap">
                  {formatDateId(activeDate)}
                </span>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <label className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <CalendarDays className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="date"
                    value={activeDate}
                    onChange={(e) => e.target.value && setActiveDate(e.target.value)}
                    aria-label="Tanggal aktif"
                    className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 tabular-nums"
                  />
                </label>

                {renderPanelSwitch()}
              </div>
            </header>

            {/* Mobile compact nav tabs */}
            <nav className="lg:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-1 overflow-x-auto no-print">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveNav(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Viewport Content */}
            <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
              {activeNav === 'scanner' && (
                <ScannerWorkspace
                  activeDate={activeDate}
                  onDateChange={setActiveDate}
                  entries={entries}
                  saving={savingTicket}
                  onCreateTicket={handleCreateTicket}
                  onUpdateStatus={handleUpdateStatus}
                  onOpenTicket={(entry) => setTicketModalEntry(entry)}
                  onGoToRecap={() => setActiveNav('rekap')}
                />
              )}

              {activeNav === 'qr_generator' && (
                <QrGeneratorView onOpenPatientPanel={() => switchPanel('pasien')} />
              )}

              {activeNav === 'antrian' && (
                <QueueView
                  activeDate={activeDate}
                  entries={entries}
                  loading={false}
                  onUpdateStatus={handleUpdateStatus}
                  onUpdateDetails={handleUpdateDetails}
                  onDelete={handleDelete}
                  onOpenTicket={(entry) => setTicketModalEntry(entry)}
                  onGoToScanner={() => setActiveNav('scanner')}
                />
              )}

              {activeNav === 'rekap' && (
                <RecapView
                  activeDate={activeDate}
                  onDateChange={setActiveDate}
                  entries={entries}
                  daysIndex={daysIndex}
                  loading={false}
                  onOpenTicket={(entry) => setTicketModalEntry(entry)}
                  onGoToScanner={() => setActiveNav('scanner')}
                />
              )}
            </main>
          </div>
        </div>
      )}

      {/* Interactive Ticket Modal */}
      <TicketModal
        entry={ticketModalEntry}
        unitName="Instalasi Farmasi"
        minimal={panelMode === 'pasien'}
        onClose={() => setTicketModalEntry(null)}
      />

      {/* Print-only thermal ticket layout */}
      <PrintableTicket
        entry={ticketModalEntry}
        unitName="Instalasi Farmasi"
        minimal={panelMode === 'pasien'}
      />

      {/* Inline Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm flex items-center gap-2.5 px-4 py-3 rounded-lg border text-xs font-medium shadow-sm no-print ${
            toast.type === 'success'
              ? 'bg-white border-emerald-200 text-emerald-800'
              : 'bg-white border-rose-200 text-rose-800'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
