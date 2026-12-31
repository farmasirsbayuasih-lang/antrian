export interface CompressedImage {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export async function compressImageForOcr(file: File, maxDimension = 1600): Promise<CompressedImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('File gambar tidak valid.'));
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('Gambar tidak dapat dimuat. Pastikan format JPG, PNG, atau WEBP.'));
      img.onload = () => {
        const { width, height } = img;
        let targetW = width;
        let targetH = height;

        if (Math.max(width, height) > maxDimension) {
          const scale = maxDimension / Math.max(width, height);
          targetW = Math.round(width * scale);
          targetH = Math.round(height * scale);
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia di browser ini.'));
          return;
        }

        // Fill white background so transparent PNG barcodes stay readable after JPEG conversion
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        const commaIdx = dataUrl.indexOf(',');
        const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

        resolve({
          dataUrl,
          base64,
          mimeType: 'image/jpeg',
        });
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function playBeep(type: 'success' | 'call' = 'success'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1174, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    }
  } catch {
    // Ignore audio errors when browser autoplay blocks AudioContext
  }
}

export function speakQueueCall(queueNumber: string, namaPasien?: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const spokenNumber = queueNumber.replace('-', ' ').split('').join(' ');
    const text = namaPasien
      ? `Nomor antrian ${spokenNumber}, atas nama ${namaPasien}, silakan menuju loket farmasi.`
      : `Nomor antrian ${spokenNumber}, silakan menuju loket farmasi.`;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'id-ID';
    utterance.rate = 0.92;
    window.speechSynthesis.speak(utterance);
  } catch {
    // SpeechSynthesis not available in all environments
  }
}
