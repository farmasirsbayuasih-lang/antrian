import {
  BLUEPRINT_LIMITS,
  cleanText,
  formatQueueNumber,
  sanitizeDraft,
  validateDraft,
} from './validation';
import type {
  PenjaminType,
  QueueDaySummary,
  QueueEntry,
  QueueEntryDraft,
} from '../types/queue';

const DAYS_STORAGE_KEY = 'antrian_farmasi_days_v1';
const ENTRIES_PREFIX = 'antrian_farmasi_entries_v1_';
const UPDATE_EVENT = 'antrian-farmasi-updated';

function entriesKey(dateKey: string): string {
  return `${ENTRIES_PREFIX}${dateKey}`;
}

function makeEntryId(): string {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `q_${Date.now()}_${rnd}`;
}

function notifyChange(dateKey?: string): void {
  try {
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: { dateKey } }));
  } catch {
    // Ignore non-browser environments
  }
}

function readDaysMap(): Record<string, QueueDaySummary> {
  try {
    const raw = localStorage.getItem(DAYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, QueueDaySummary>) : {};
  } catch {
    return {};
  }
}

function writeDaysMap(map: Record<string, QueueDaySummary>): void {
  localStorage.setItem(DAYS_STORAGE_KEY, JSON.stringify(map));
}

function readEntries(dateKey: string): QueueEntry[] {
  try {
    const raw = localStorage.getItem(entriesKey(dateKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QueueEntry[]) : [];
  } catch {
    return [];
  }
}

function writeEntries(dateKey: string, list: QueueEntry[]): void {
  localStorage.setItem(entriesKey(dateKey), JSON.stringify(list));
}

function recomputeDaySummary(
  dateKey: string,
  entries: QueueEntry[],
  prev?: QueueDaySummary,
): QueueDaySummary {
  const nowIso = new Date().toISOString();
  let lastSeqNonRacikan = prev?.lastSeqNonRacikan ?? 0;
  let lastSeqRacikan = prev?.lastSeqRacikan ?? 0;
  let lastSeqPrioritas = prev?.lastSeqPrioritas ?? 0;
  let waitingCount = 0;
  let calledCount = 0;
  let completedCount = 0;
  let cancelledCount = 0;

  for (const e of entries) {
    if (e.serviceType === 'Racikan' && e.sequence > lastSeqRacikan) lastSeqRacikan = e.sequence;
    else if (e.serviceType === 'Prioritas' && e.sequence > lastSeqPrioritas) lastSeqPrioritas = e.sequence;
    else if (e.serviceType === 'Non-Racikan' && e.sequence > lastSeqNonRacikan) lastSeqNonRacikan = e.sequence;

    if (e.status === 'Menunggu') waitingCount += 1;
    else if (e.status === 'Dipanggil') calledCount += 1;
    else if (e.status === 'Selesai') completedCount += 1;
    else if (e.status === 'Batal') cancelledCount += 1;
  }

  return {
    dateKey,
    lastSeqNonRacikan,
    lastSeqRacikan,
    lastSeqPrioritas,
    totalCount: entries.length,
    waitingCount,
    calledCount,
    completedCount,
    cancelledCount,
    createdAt: prev?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
}

function sortEntriesDesc(list: QueueEntry[]): QueueEntry[] {
  return [...list].sort((a, b) => {
    const tA = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tB = b.createdAt ? Date.parse(b.createdAt) : 0;
    if (tA !== tB) return tB - tA;
    return b.queueNumber.localeCompare(a.queueNumber);
  });
}

export function previewNextQueueNumber(
  dateKey: string,
  serviceType: 'Non-Racikan' | 'Racikan',
): string {
  const daysMap = readDaysMap();
  const prevDay = daysMap[dateKey];
  const nextSeq =
    serviceType === 'Racikan'
      ? (prevDay?.lastSeqRacikan ?? 0) + 1
      : (prevDay?.lastSeqNonRacikan ?? 0) + 1;
  return formatQueueNumber(serviceType, nextSeq);
}

export async function issueQueueTicket(rawDraft: QueueEntryDraft): Promise<QueueEntry> {
  const draft = sanitizeDraft(rawDraft);
  const validationError = validateDraft(draft);
  if (validationError) {
    throw new Error(validationError);
  }

  const daysMap = readDaysMap();
  const prevDay = daysMap[draft.dateKey];
  const entries = readEntries(draft.dateKey);

  let nextSeq = 1;
  if (draft.serviceType === 'Racikan') {
    nextSeq = (prevDay?.lastSeqRacikan ?? 0) + 1;
  } else if (draft.serviceType === 'Prioritas') {
    nextSeq = (prevDay?.lastSeqPrioritas ?? 0) + 1;
  } else {
    nextSeq = (prevDay?.lastSeqNonRacikan ?? 0) + 1;
  }

  const nowIso = new Date().toISOString();
  const entry: QueueEntry = {
    id: makeEntryId(),
    dateKey: draft.dateKey,
    queueNumber: formatQueueNumber(draft.serviceType, nextSeq),
    sequence: nextSeq,
    serviceType: draft.serviceType,
    noRm: draft.noRm,
    namaPasien: draft.namaPasien,
    tanggalLahir: draft.tanggalLahir,
    poliUnit: draft.poliUnit,
    jenisPenjamin: draft.jenisPenjamin,
    rawBarcode: draft.rawBarcode,
    sourceMethod: draft.sourceMethod,
    catatan: draft.catatan,
    status: 'Menunggu',
    calledCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const nextEntries = sortEntriesDesc([entry, ...entries]);
  writeEntries(draft.dateKey, nextEntries);

  const summary = recomputeDaySummary(draft.dateKey, nextEntries, {
    ...recomputeDaySummary(draft.dateKey, entries, prevDay),
    lastSeqNonRacikan:
      draft.serviceType === 'Non-Racikan' ? nextSeq : (prevDay?.lastSeqNonRacikan ?? 0),
    lastSeqRacikan:
      draft.serviceType === 'Racikan' ? nextSeq : (prevDay?.lastSeqRacikan ?? 0),
    lastSeqPrioritas:
      draft.serviceType === 'Prioritas' ? nextSeq : (prevDay?.lastSeqPrioritas ?? 0),
  });
  daysMap[draft.dateKey] = summary;
  writeDaysMap(daysMap);

  notifyChange(draft.dateKey);
  return entry;
}

export async function updateTicketStatus(
  dateKey: string,
  entryId: string,
  nextStatus: 'Dipanggil' | 'Selesai' | 'Batal',
): Promise<void> {
  const entries = readEntries(dateKey);
  const idx = entries.findIndex((e) => e.id === entryId);
  if (idx < 0) {
    throw new Error('Data antrian tidak ditemukan.');
  }

  const current = entries[idx];
  if (current.status === 'Selesai' || current.status === 'Batal') {
    throw new Error(`Antrian ${current.queueNumber} sudah berstatus ${current.status}.`);
  }

  const updated: QueueEntry = {
    ...current,
    status: nextStatus,
    calledCount: nextStatus === 'Dipanggil' ? Math.min((current.calledCount || 0) + 1, 50) : current.calledCount,
    updatedAt: new Date().toISOString(),
  };

  const nextEntries = [...entries];
  nextEntries[idx] = updated;
  writeEntries(dateKey, sortEntriesDesc(nextEntries));

  const daysMap = readDaysMap();
  daysMap[dateKey] = recomputeDaySummary(dateKey, nextEntries, daysMap[dateKey]);
  writeDaysMap(daysMap);

  notifyChange(dateKey);
}

export async function updateTicketDetails(
  dateKey: string,
  entryId: string,
  details: {
    namaPasien: string;
    noRm: string;
    tanggalLahir: string;
    poliUnit: string;
    jenisPenjamin: PenjaminType;
    catatan: string;
  },
): Promise<void> {
  const namaPasien = cleanText(details.namaPasien, BLUEPRINT_LIMITS.namaPasienMaxLength);
  const noRm = cleanText(details.noRm, BLUEPRINT_LIMITS.noRmMaxLength);
  if (!namaPasien || !noRm) {
    throw new Error('Nama pasien dan Nomor RM wajib diisi.');
  }

  const entries = readEntries(dateKey);
  const idx = entries.findIndex((e) => e.id === entryId);
  if (idx < 0) {
    throw new Error('Data antrian tidak ditemukan.');
  }

  const updated: QueueEntry = {
    ...entries[idx],
    namaPasien,
    noRm,
    tanggalLahir: cleanText(details.tanggalLahir, BLUEPRINT_LIMITS.tanggalLahirMaxLength),
    poliUnit: cleanText(details.poliUnit, BLUEPRINT_LIMITS.poliUnitMaxLength),
    jenisPenjamin: details.jenisPenjamin,
    catatan: cleanText(details.catatan, BLUEPRINT_LIMITS.catatanMaxLength),
    updatedAt: new Date().toISOString(),
  };

  const nextEntries = [...entries];
  nextEntries[idx] = updated;
  writeEntries(dateKey, sortEntriesDesc(nextEntries));
  notifyChange(dateKey);
}

export async function updateTicketFromPatientBarcode(
  dateKey: string,
  entryId: string,
  payload: {
    namaPasien: string;
    noRm: string;
    poliUnit: string;
    tanggalLahir: string;
    serviceType: 'Non-Racikan' | 'Racikan';
    rawBarcode: string;
    jenisPenjamin?: PenjaminType;
    catatan?: string;
  },
): Promise<QueueEntry> {
  const namaPasien = cleanText(payload.namaPasien, BLUEPRINT_LIMITS.namaPasienMaxLength);
  const noRm = cleanText(payload.noRm, BLUEPRINT_LIMITS.noRmMaxLength);
  if (!namaPasien || !noRm) {
    throw new Error('Nama pasien dan Nomor RM wajib diisi atau terdeteksi.');
  }

  const entries = readEntries(dateKey);
  const idx = entries.findIndex((e) => e.id === entryId);
  if (idx < 0) {
    throw new Error('Data antrian tidak ditemukan.');
  }

  const current = entries[idx];
  const daysMap = readDaysMap();
  const prevDay = daysMap[dateKey];

  let nextQueueNumber = current.queueNumber;
  let nextSequence = current.sequence;
  let nextLastNonRacikan = prevDay?.lastSeqNonRacikan ?? 0;
  let nextLastRacikan = prevDay?.lastSeqRacikan ?? 0;

  if (payload.serviceType !== current.serviceType) {
    if (payload.serviceType === 'Racikan') {
      nextSequence = nextLastRacikan + 1;
      nextLastRacikan = nextSequence;
    } else {
      nextSequence = nextLastNonRacikan + 1;
      nextLastNonRacikan = nextSequence;
    }
    nextQueueNumber = formatQueueNumber(payload.serviceType, nextSequence);
  }

  const updated: QueueEntry = {
    ...current,
    queueNumber: nextQueueNumber,
    sequence: nextSequence,
    serviceType: payload.serviceType,
    namaPasien,
    noRm,
    poliUnit: cleanText(payload.poliUnit, BLUEPRINT_LIMITS.poliUnitMaxLength),
    tanggalLahir: cleanText(payload.tanggalLahir, BLUEPRINT_LIMITS.tanggalLahirMaxLength),
    jenisPenjamin: payload.jenisPenjamin ?? current.jenisPenjamin,
    rawBarcode: cleanText(payload.rawBarcode || current.rawBarcode, BLUEPRINT_LIMITS.rawBarcodeMaxLength),
    catatan: cleanText(payload.catatan ?? current.catatan, BLUEPRINT_LIMITS.catatanMaxLength),
    updatedAt: new Date().toISOString(),
  };

  const nextEntries = [...entries];
  nextEntries[idx] = updated;
  const sorted = sortEntriesDesc(nextEntries);
  writeEntries(dateKey, sorted);

  const summary = recomputeDaySummary(dateKey, sorted, {
    ...recomputeDaySummary(dateKey, sorted, prevDay),
    lastSeqNonRacikan: nextLastNonRacikan,
    lastSeqRacikan: nextLastRacikan,
  });
  daysMap[dateKey] = summary;
  writeDaysMap(daysMap);

  notifyChange(dateKey);
  return updated;
}

export async function deleteTicket(dateKey: string, entryId: string): Promise<void> {
  const entries = readEntries(dateKey);
  const nextEntries = entries.filter((e) => e.id !== entryId);
  writeEntries(dateKey, nextEntries);

  const daysMap = readDaysMap();
  if (nextEntries.length === 0) {
    delete daysMap[dateKey];
  } else {
    daysMap[dateKey] = recomputeDaySummary(dateKey, nextEntries, daysMap[dateKey]);
  }
  writeDaysMap(daysMap);

  notifyChange(dateKey);
}

export function subscribeQueueDayEntries(
  dateKey: string,
  onData: (entries: QueueEntry[]) => void,
): () => void {
  const emit = () => {
    onData(sortEntriesDesc(readEntries(dateKey)));
  };

  emit();

  const onLocalUpdate = (ev: Event) => {
    const custom = ev as CustomEvent<{ dateKey?: string }>;
    if (!custom.detail?.dateKey || custom.detail.dateKey === dateKey) {
      emit();
    }
  };

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === entriesKey(dateKey) || ev.key === null) {
      emit();
    }
  };

  window.addEventListener(UPDATE_EVENT, onLocalUpdate);
  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener(UPDATE_EVENT, onLocalUpdate);
    window.removeEventListener('storage', onStorage);
  };
}

export async function fetchQueueDaysIndex(): Promise<QueueDaySummary[]> {
  const map = readDaysMap();
  return Object.values(map).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}
