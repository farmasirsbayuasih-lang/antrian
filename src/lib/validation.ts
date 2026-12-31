import type { PenjaminType, QueueEntryDraft, ServiceType } from '../types/queue';

// Synchronized verbatim with firebase-blueprint.json
export const BLUEPRINT_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  dateKeyPattern: /^\d{4}-\d{2}-\d{2}$/,
  queueNumberPattern: /^[ABP]-\d{3,4}$/,
  noRmMaxLength: 40,
  namaPasienMaxLength: 160,
  tanggalLahirMaxLength: 32,
  poliUnitMaxLength: 100,
  rawBarcodeMaxLength: 300,
  catatanMaxLength: 300,
  displayNameMaxLength: 120,
  unitNameMaxLength: 120,
  emailMaxLength: 200,
} as const;

export const ADMIN_EMAIL = 'farmasi.rsbayuasih@gmail.com';

export function getTodayDateKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDateId(dateKey: string): string {
  if (!BLUEPRINT_LIMITS.dateKeyPattern.test(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatShortDateId(dateKey: string): string {
  if (!BLUEPRINT_LIMITS.dateKeyPattern.test(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatTimeId(ts: string | number | null | undefined): string {
  if (!ts) return '--:--';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '--:--';
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function getServicePrefix(serviceType: ServiceType): 'A' | 'B' | 'P' {
  if (serviceType === 'Racikan') return 'B';
  if (serviceType === 'Prioritas') return 'P';
  return 'A';
}

export function formatQueueNumber(serviceType: ServiceType, seq: number): string {
  const prefix = getServicePrefix(serviceType);
  return `${prefix}-${String(seq).padStart(3, '0')}`;
}

export function cleanText(value: string, maxLength: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function sanitizeDraft(draft: QueueEntryDraft): QueueEntryDraft {
  const validServices: ServiceType[] = ['Non-Racikan', 'Racikan', 'Prioritas'];
  const validPenjamin: PenjaminType[] = ['BPJS', 'Umum', 'Asuransi', 'Tidak Diketahui'];

  return {
    dateKey: BLUEPRINT_LIMITS.dateKeyPattern.test(draft.dateKey)
      ? draft.dateKey
      : getTodayDateKey(),
    serviceType: validServices.includes(draft.serviceType) ? draft.serviceType : 'Non-Racikan',
    noRm: cleanText(draft.noRm, BLUEPRINT_LIMITS.noRmMaxLength),
    namaPasien: cleanText(draft.namaPasien, BLUEPRINT_LIMITS.namaPasienMaxLength),
    tanggalLahir: cleanText(draft.tanggalLahir, BLUEPRINT_LIMITS.tanggalLahirMaxLength),
    poliUnit: cleanText(draft.poliUnit, BLUEPRINT_LIMITS.poliUnitMaxLength),
    jenisPenjamin: validPenjamin.includes(draft.jenisPenjamin)
      ? draft.jenisPenjamin
      : 'Tidak Diketahui',
    rawBarcode: cleanText(draft.rawBarcode, BLUEPRINT_LIMITS.rawBarcodeMaxLength),
    sourceMethod: draft.sourceMethod,
    catatan: cleanText(draft.catatan, BLUEPRINT_LIMITS.catatanMaxLength),
  };
}

export function validateDraft(draft: QueueEntryDraft): string | null {
  if (!BLUEPRINT_LIMITS.dateKeyPattern.test(draft.dateKey)) {
    return 'Format tanggal rekap tidak valid (YYYY-MM-DD).';
  }
  if (!draft.noRm || draft.noRm.trim().length < 1) {
    return 'Nomor RM wajib diisi.';
  }
  if (draft.noRm.trim().length > BLUEPRINT_LIMITS.noRmMaxLength) {
    return `Nomor RM maksimal ${BLUEPRINT_LIMITS.noRmMaxLength} karakter.`;
  }
  if (!draft.namaPasien || draft.namaPasien.trim().length < 1) {
    return 'Nama pasien wajib diisi.';
  }
  if (draft.namaPasien.trim().length > BLUEPRINT_LIMITS.namaPasienMaxLength) {
    return `Nama pasien maksimal ${BLUEPRINT_LIMITS.namaPasienMaxLength} karakter.`;
  }
  return null;
}

export interface ParsedQrData {
  rawBarcode: string;
  noRm: string;
  namaPasien: string;
  tanggalLahir: string;
  poliUnit: string;
  jenisPenjamin: PenjaminType;
  jenisLayanan: ServiceType;
  tanggalLabel: string;
}

function normalizePenjamin(input: string): PenjaminType {
  const upper = input.toUpperCase();
  if (upper.includes('BPJS') || upper.includes('JKN') || upper.includes('KIS')) return 'BPJS';
  if (upper.includes('UMUM') || upper.includes('PRIBADI') || upper.includes('TUNAI')) return 'Umum';
  if (upper.includes('ASURANSI') || upper.includes('INSURANCE') || upper.includes('PERUSAHAAN')) return 'Asuransi';
  return 'Tidak Diketahui';
}

function normalizeService(input: string): ServiceType {
  const upper = input.toUpperCase();
  if (upper.includes('RACIK') || upper.includes('PUYER')) return 'Racikan';
  if (upper.includes('PRIORITAS') || upper.includes('CITO') || upper.includes('IGD') || upper.includes('LANSIA')) {
    return 'Prioritas';
  }
  return 'Non-Racikan';
}

/**
 * Parse common Indonesian hospital QR code / barcode formats locally:
 * 1) JSON object: {"rm":"001234","nama":"Siti Aminah","poli":"Poli Dalam","penjamin":"BPJS"}
 * 2) Pipe/semicolon delimited: RM|NAMA|TGL_LAHIR|POLI|PENJAMIN|LAYANAN
 * 3) Key-value text: "RM:001234;NAMA:Budi Santoso"
 * 4) Pure numeric/alphanumeric RM barcode string (e.g., "00-12-34-56" or "00123456")
 */
export function parseStructuredQrPayload(raw: string): ParsedQrData {
  const trimmed = cleanText(raw, BLUEPRINT_LIMITS.rawBarcodeMaxLength);
  const empty: ParsedQrData = {
    rawBarcode: trimmed,
    noRm: '',
    namaPasien: '',
    tanggalLahir: '',
    poliUnit: '',
    jenisPenjamin: 'Tidak Diketahui',
    jenisLayanan: 'Non-Racikan',
    tanggalLabel: '',
  };

  if (!trimmed) return empty;

  // 0) Direct URL QR code (e.g. https://app/?panel=pasien&layanan=Racikan&rm=...)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const rmParam = url.searchParams.get('rm') ?? url.searchParams.get('noRm') ?? '';
      const namaParam = url.searchParams.get('nama') ?? '';
      const poliParam = url.searchParams.get('poli') ?? '';
      const dobParam = url.searchParams.get('tgl_lahir') ?? url.searchParams.get('dob') ?? '';
      const penjaminParam = url.searchParams.get('penjamin') ?? '';
      const layananParam = url.searchParams.get('layanan') ?? '';
      const tglParam = url.searchParams.get('tgl') ?? '';
      return {
        rawBarcode: trimmed,
        noRm: cleanText(rmParam, BLUEPRINT_LIMITS.noRmMaxLength),
        namaPasien: cleanText(namaParam, BLUEPRINT_LIMITS.namaPasienMaxLength),
        tanggalLahir: cleanText(dobParam, BLUEPRINT_LIMITS.tanggalLahirMaxLength),
        poliUnit: cleanText(poliParam, BLUEPRINT_LIMITS.poliUnitMaxLength),
        jenisPenjamin: normalizePenjamin(penjaminParam),
        jenisLayanan: normalizeService(layananParam),
        tanggalLabel: BLUEPRINT_LIMITS.dateKeyPattern.test(tglParam) ? tglParam : '',
      };
    } catch {
      return empty;
    }
  }

  // 1) JSON format
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const str = (keys: string[]) => {
        for (const k of keys) {
          const found = Object.keys(obj).find((ok) => ok.toLowerCase() === k.toLowerCase());
          if (found && typeof obj[found] === 'string') return String(obj[found]).trim();
          if (found && typeof obj[found] === 'number') return String(obj[found]);
        }
        return '';
      };
      const tgl = str(['tanggal', 'tgl', 'date', 'tanggal_kunjungan']);
      return {
        rawBarcode: trimmed,
        noRm: cleanText(str(['noRm', 'no_rm', 'rm', 'mrn', 'norm', 'no_cm', 'nocm']), BLUEPRINT_LIMITS.noRmMaxLength),
        namaPasien: cleanText(str(['namaPasien', 'nama_pasien', 'nama', 'name', 'patient']), BLUEPRINT_LIMITS.namaPasienMaxLength),
        tanggalLahir: cleanText(str(['tanggalLahir', 'tgl_lahir', 'dob', 'lahir']), BLUEPRINT_LIMITS.tanggalLahirMaxLength),
        poliUnit: cleanText(str(['poliUnit', 'poli', 'unit', 'klinik', 'ruang']), BLUEPRINT_LIMITS.poliUnitMaxLength),
        jenisPenjamin: normalizePenjamin(str(['jenisPenjamin', 'penjamin', 'bayar', 'asuransi', 'cara_bayar'])),
        jenisLayanan: normalizeService(str(['jenisLayanan', 'layanan', 'resep', 'prioritas'])),
        tanggalLabel: BLUEPRINT_LIMITS.dateKeyPattern.test(tgl) ? tgl : '',
      };
    } catch {
      // Fall through to text parsers
    }
  }

  // 2) Key-value lines or semicolon pairs (RM:12345;NAMA:Ahmad)
  if (/(?:RM|NO[.\s_]?RM|MRN)\s*[:=]/i.test(trimmed)) {
    const rmMatch = trimmed.match(/(?:NO[.\s_]?RM|RM|MRN|NO[.\s_]?CM)\s*[:=]\s*([^|;\n,]+)/i);
    const namaMatch = trimmed.match(/(?:NAMA(?:\s+PASIEN)?|NAME)\s*[:=]\s*([^|;\n,]+)/i);
    const dobMatch = trimmed.match(/(?:TGL[.\s_]?LAHIR|LAHIR|DOB)\s*[:=]\s*([^|;\n,]+)/i);
    const poliMatch = trimmed.match(/(?:POLI|UNIT|KLINIK|RUANG)\s*[:=]\s*([^|;\n,]+)/i);
    const penjaminMatch = trimmed.match(/(?:PENJAMIN|BAYAR|BPJS|ASURANSI)\s*[:=]\s*([^|;\n,]+)/i);
    const layananMatch = trimmed.match(/(?:LAYANAN|JENIS|RESEP)\s*[:=]\s*([^|;\n,]+)/i);
    const dateMatch = trimmed.match(/(\d{4}-\d{2}-\d{2})/);

    return {
      rawBarcode: trimmed,
      noRm: cleanText(rmMatch?.[1] ?? '', BLUEPRINT_LIMITS.noRmMaxLength),
      namaPasien: cleanText(namaMatch?.[1] ?? '', BLUEPRINT_LIMITS.namaPasienMaxLength),
      tanggalLahir: cleanText(dobMatch?.[1] ?? '', BLUEPRINT_LIMITS.tanggalLahirMaxLength),
      poliUnit: cleanText(poliMatch?.[1] ?? '', BLUEPRINT_LIMITS.poliUnitMaxLength),
      jenisPenjamin: normalizePenjamin(penjaminMatch?.[1] ?? trimmed),
      jenisLayanan: normalizeService(layananMatch?.[1] ?? trimmed),
      tanggalLabel: dateMatch?.[1] ?? '',
    };
  }

  // 3) Pipe-delimited hospital QR: RM|NAMA|TGL_LAHIR|POLI|PENJAMIN|LAYANAN
  if (trimmed.includes('|')) {
    const parts = trimmed.split('|').map((p) => p.trim());
    const datePart = parts.find((p) => BLUEPRINT_LIMITS.dateKeyPattern.test(p)) ?? '';
    return {
      rawBarcode: trimmed,
      noRm: cleanText(parts[0] ?? '', BLUEPRINT_LIMITS.noRmMaxLength),
      namaPasien: cleanText(parts[1] ?? '', BLUEPRINT_LIMITS.namaPasienMaxLength),
      tanggalLahir: cleanText(parts[2] ?? '', BLUEPRINT_LIMITS.tanggalLahirMaxLength),
      poliUnit: cleanText(parts[3] ?? '', BLUEPRINT_LIMITS.poliUnitMaxLength),
      jenisPenjamin: normalizePenjamin(parts[4] ?? trimmed),
      jenisLayanan: normalizeService(parts[5] ?? trimmed),
      tanggalLabel: datePart,
    };
  }

  // 4) Plain barcode (digits/dashes/alphanumeric code) -> treat as No. RM
  if (/^[0-9A-Za-z\-/.]{4,32}$/.test(trimmed)) {
    return {
      ...empty,
      noRm: cleanText(trimmed, BLUEPRINT_LIMITS.noRmMaxLength),
    };
  }

  return empty;
}

export function getStatusLabel(status: string): string {
  return status;
}

export function buildCsvContent(entries: {
  queueNumber: string;
  dateKey: string;
  waktu: string;
  noRm: string;
  namaPasien: string;
  tanggalLahir: string;
  poliUnit: string;
  jenisPenjamin: string;
  serviceType: string;
  sourceMethod: string;
  rawBarcode: string;
  status: string;
  catatan: string;
}[]): string {
  const headers = [
    'No Antrian',
    'Tanggal',
    'Waktu',
    'No RM',
    'Nama Pasien',
    'Tanggal Lahir',
    'Poli / Unit',
    'Penjamin',
    'Jenis Layanan',
    'Sumber Input',
    'Kode Barcode / QR',
    'Status',
    'Catatan',
  ];

  const escapeCsv = (val: string) => {
    const safe = String(val ?? '').replace(/"/g, '""');
    // Guard against spreadsheet formula injection on exported CSV
    const guarded = /^[=+\-@\t\r]/.test(safe) ? `'${safe}` : safe;
    return `"${guarded}"`;
  };

  const rows = entries.map((e) =>
    [
      e.queueNumber,
      e.dateKey,
      e.waktu,
      e.noRm,
      e.namaPasien,
      e.tanggalLahir,
      e.poliUnit,
      e.jenisPenjamin,
      e.serviceType,
      e.sourceMethod === 'upload_foto'
        ? 'Upload Foto Barcode'
        : e.sourceMethod === 'scan_qr'
          ? 'Scan QR Kamera'
          : 'Input Manual',
      e.rawBarcode,
      e.status,
      e.catatan,
    ]
      .map(escapeCsv)
      .join(','),
  );

  return '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
}
