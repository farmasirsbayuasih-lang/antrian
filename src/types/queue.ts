export type ServiceType = 'Non-Racikan' | 'Racikan' | 'Prioritas';
export type PenjaminType = 'BPJS' | 'Umum' | 'Asuransi' | 'Tidak Diketahui';
export type SourceMethod = 'upload_foto' | 'scan_qr' | 'manual';
export type QueueStatus = 'Menunggu' | 'Dipanggil' | 'Selesai' | 'Batal';

export interface QueueDaySummary {
  dateKey: string;
  lastSeqNonRacikan: number;
  lastSeqRacikan: number;
  lastSeqPrioritas: number;
  totalCount: number;
  waitingCount: number;
  calledCount: number;
  completedCount: number;
  cancelledCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface QueueEntry {
  id: string;
  dateKey: string;
  queueNumber: string;
  sequence: number;
  serviceType: ServiceType;
  noRm: string;
  namaPasien: string;
  tanggalLahir: string;
  poliUnit: string;
  jenisPenjamin: PenjaminType;
  rawBarcode: string;
  sourceMethod: SourceMethod;
  catatan: string;
  status: QueueStatus;
  calledCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface QueueEntryDraft {
  dateKey: string;
  serviceType: ServiceType;
  noRm: string;
  namaPasien: string;
  tanggalLahir: string;
  poliUnit: string;
  jenisPenjamin: PenjaminType;
  rawBarcode: string;
  sourceMethod: SourceMethod;
  catatan: string;
}

export interface ExtractedLabelResult {
  rawBarcode: string;
  noRm: string;
  namaPasien: string;
  tanggalLahir: string;
  poliUnit: string;
  jenisPenjamin: PenjaminType;
  jenisLayanan: ServiceType;
  tanggalLabel: string;
  confidence: 'tinggi' | 'sedang' | 'rendah';
  catatan: string;
}

export type ActiveNav = 'scanner' | 'qr_generator' | 'antrian' | 'rekap';
export type ScanMode = 'upload' | 'camera' | 'manual';
