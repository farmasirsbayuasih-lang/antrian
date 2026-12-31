import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

let cachedAi: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 8_500_000; // ~6MB binary image

const extractLabelSchema = {
  type: 'object',
  properties: {
    rawBarcode: {
      type: 'string',
      description: 'Teks atau angka yang terbaca dari barcode atau QR code pada foto (kosongkan jika tidak terbaca).',
    },
    noRm: {
      type: 'string',
      description: 'Nomor Rekam Medis pasien (No. RM / RM / MRN / No.CM), format bersih apa adanya seperti tertera di label.',
    },
    namaPasien: {
      type: 'string',
      description: 'Nama lengkap pasien seperti tertera pada stiker/label/resep (tanpa gelar jika tidak tertulis).',
    },
    tanggalLahir: {
      type: 'string',
      description: 'Tanggal lahir pasien jika tertera pada label (contoh: 1990-05-14 atau 14-05-1990), kosongkan jika tidak ada.',
    },
    poliUnit: {
      type: 'string',
      description: 'Asal poliklinik, ruang rawat, atau instalasi (contoh: Poli Dalam, Poli Anak, IGD), kosongkan jika tidak ada.',
    },
    jenisPenjamin: {
      type: 'string',
      enum: ['BPJS', 'Umum', 'Asuransi', 'Tidak Diketahui'],
      description: 'Cara bayar/penjamin pasien jika tertera (BPJS/JKN/KIS -> BPJS, Umum/Pribadi -> Umum, Asuransi swasta -> Asuransi).',
    },
    jenisLayanan: {
      type: 'string',
      enum: ['Non-Racikan', 'Racikan', 'Prioritas'],
      description: 'Pilih Racikan hanya jika label/resep menyebut racikan/puyer/kapsul racik. Pilih Prioritas jika menyebut cito/IGD/lansia/prioritas. Selain itu pilih Non-Racikan.',
    },
    tanggalLabel: {
      type: 'string',
      description: 'Tanggal pelayanan/kunjungan/resep pada label dalam format YYYY-MM-DD jika tertera jelas, kosongkan jika tidak ada.',
    },
    confidence: {
      type: 'string',
      enum: ['tinggi', 'sedang', 'rendah'],
      description: 'Tingkat kejelasan teks pada foto label.',
    },
    catatan: {
      type: 'string',
      description: 'Ringkasan singkat (maksimal 1 kalimat bahasa Indonesia) tentang data yang berhasil dibaca atau hal yang perlu dicek petugas.',
    },
  },
  required: [
    'rawBarcode',
    'noRm',
    'namaPasien',
    'tanggalLahir',
    'poliUnit',
    'jenisPenjamin',
    'jenisLayanan',
    'tanggalLabel',
    'confidence',
    'catatan',
  ],
};

function sanitizeExtractedString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/extract-label', async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType, rawBarcodeHint } = req.body ?? {};

      if (typeof imageBase64 !== 'string' || imageBase64.length < 20) {
        res.status(400).json({ error: 'File gambar barcode tidak valid atau kosong.' });
        return;
      }

      if (imageBase64.length > MAX_BASE64_LENGTH) {
        res.status(400).json({ error: 'Ukuran gambar terlalu besar. Gunakan foto maksimal 6 MB.' });
        return;
      }

      const normalizedMime = typeof mimeType === 'string' ? mimeType.toLowerCase() : 'image/jpeg';
      if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
        res.status(400).json({ error: 'Format gambar harus JPG, PNG, atau WEBP.' });
        return;
      }

      const cleanBase64 = imageBase64.includes(',')
        ? imageBase64.slice(imageBase64.indexOf(',') + 1)
        : imageBase64;

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'Kunci layanan pembaca label otomatis belum tersedia di server. Silakan periksa pengaturan Secrets atau isi data pasien secara manual.',
        });
        return;
      }

      const hintText =
        typeof rawBarcodeHint === 'string' && rawBarcodeHint.trim().length > 0
          ? `Hasil decode barcode/QR otomatis di perangkat: "${rawBarcodeHint.trim().slice(0, 300)}". Gunakan ini untuk membantu pencocokan nomor RM atau data pasien.`
          : 'Tidak ada hasil decode barcode otomatis lokal; baca teks serta angka barcode langsung dari gambar jika terlihat.';

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Anda adalah sistem pembaca stiker identitas pasien, gelang pasien, barcode RM, SEP BPJS, dan label resep farmasi rumah sakit di Indonesia. Ekstrak informasi seakurat mungkin sesuai teks yang terlihat. Jangan mengarang nama pasien atau nomor RM jika tidak terbaca pada foto; kosongkan field yang tidak ditemukan.',
        generation_config: {
          thinking_level: 'low',
        },
        input: [
          {
            type: 'image',
            mime_type: normalizedMime,
            data: cleanBase64,
          },
          {
            type: 'text',
            text: `Bacalah label/barcode/QR pada foto ini dan ekstrak data pasien untuk rekap antrian farmasi. ${hintText}`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: extractLabelSchema,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({
          error: 'Layanan pembaca label tidak mengembalikan hasil. Silakan coba foto yang lebih jelas atau isi manual.',
        });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        res.status(502).json({
          error: 'Hasil pembacaan label tidak dapat diproses. Silakan ulangi unggah foto.',
        });
        return;
      }

      const validPenjamin = ['BPJS', 'Umum', 'Asuransi', 'Tidak Diketahui'];
      const validLayanan = ['Non-Racikan', 'Racikan', 'Prioritas'];
      const validConfidence = ['tinggi', 'sedang', 'rendah'];

      const tanggalLabelRaw = sanitizeExtractedString(parsed.tanggalLabel, 32);
      const tanggalLabel = /^\d{4}-\d{2}-\d{2}$/.test(tanggalLabelRaw) ? tanggalLabelRaw : '';

      const result = {
        rawBarcode: sanitizeExtractedString(parsed.rawBarcode, 300),
        noRm: sanitizeExtractedString(parsed.noRm, 40),
        namaPasien: sanitizeExtractedString(parsed.namaPasien, 160),
        tanggalLahir: sanitizeExtractedString(parsed.tanggalLahir, 32),
        poliUnit: sanitizeExtractedString(parsed.poliUnit, 100),
        jenisPenjamin: validPenjamin.includes(String(parsed.jenisPenjamin))
          ? String(parsed.jenisPenjamin)
          : 'Tidak Diketahui',
        jenisLayanan: validLayanan.includes(String(parsed.jenisLayanan))
          ? String(parsed.jenisLayanan)
          : 'Non-Racikan',
        tanggalLabel,
        confidence: validConfidence.includes(String(parsed.confidence))
          ? String(parsed.confidence)
          : 'sedang',
        catatan: sanitizeExtractedString(parsed.catatan, 300),
      };

      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan saat membaca foto barcode.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
            ? 500
            : 500;

      const userMessage =
        status === 429
          ? 'Kuota layanan pembaca label sedang penuh. Coba beberapa saat lagi atau isi data pasien secara manual.'
          : message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')
            ? 'Kunci layanan Gemini perlu diperiksa di panel Settings > Secrets.'
            : 'Gagal membaca foto barcode secara otomatis. Pastikan foto cukup terang dan coba lagi.';

      console.error('Extract label error:', message);
      res.status(status).json({ error: userMessage });
    }
  });

  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Antrian Farmasi server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
