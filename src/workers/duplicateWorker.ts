export interface WorkerScanInputItem {
  id: string;
  file: File;
}

export interface WorkerImageFingerprint {
  id: string;
  sha256: string;
  dhashHex: string;
  width: number;
  height: number;
  sharpness: number;
  size: number;
  error?: string;
}

export type WorkerOutboundMessage =
  | {
      type: 'progress';
      processed: number;
      total: number;
      fileName: string;
    }
  | {
      type: 'complete';
      results: WorkerImageFingerprint[];
    };

function bufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function computeDHashAndSharpness(bitmap: ImageBitmap): {
  dhashHex: string;
  sharpness: number;
} {
  // 1) dHash: 9x8 grayscale luminance comparison -> 64-bit hash
  const dCanvas = new OffscreenCanvas(9, 8);
  const dCtx = dCanvas.getContext('2d', {willReadFrequently: true});
  if (!dCtx) {
    throw new Error('OffscreenCanvas 2D context unavailable');
  }
  dCtx.imageSmoothingEnabled = true;
  dCtx.imageSmoothingQuality = 'high';
  dCtx.drawImage(bitmap, 0, 0, 9, 8);
  const dData = dCtx.getImageData(0, 0, 9, 8).data;

  const gray = new Float32Array(72);
  for (let i = 0; i < 72; i++) {
    const o = i * 4;
    gray[i] = 0.299 * dData[o] + 0.587 * dData[o + 1] + 0.114 * dData[o + 2];
  }

  let hash = 0n;
  let bitPos = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = gray[y * 9 + x];
      const right = gray[y * 9 + x + 1];
      if (left > right) {
        hash |= 1n << bitPos;
      }
      bitPos += 1n;
    }
  }
  const dhashHex = hash.toString(16).padStart(16, '0');

  // 2) Sharpness metric via Laplacian variance on 64x64 thumbnail
  const sCanvas = new OffscreenCanvas(64, 64);
  const sCtx = sCanvas.getContext('2d', {willReadFrequently: true});
  let sharpness = 0;
  if (sCtx) {
    sCtx.drawImage(bitmap, 0, 0, 64, 64);
    const sData = sCtx.getImageData(0, 0, 64, 64).data;
    const lum = new Float32Array(64 * 64);
    for (let i = 0; i < lum.length; i++) {
      const o = i * 4;
      lum[i] = 0.299 * sData[o] + 0.587 * sData[o + 1] + 0.114 * sData[o + 2];
    }
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let y = 1; y < 63; y++) {
      for (let x = 1; x < 63; x++) {
        const idx = y * 64 + x;
        const lap =
          lum[idx - 64] +
          lum[idx + 64] +
          lum[idx - 1] +
          lum[idx + 1] -
          4 * lum[idx];
        sum += lap;
        sumSq += lap * lap;
        count++;
      }
    }
    if (count > 0) {
      const mean = sum / count;
      sharpness = sumSq / count - mean * mean;
    }
  }

  return {dhashHex, sharpness};
}

self.onmessage = async (event: MessageEvent<{items: WorkerScanInputItem[]}>) => {
  const {items} = event.data;
  const results: WorkerImageFingerprint[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    try {
      const arrayBuffer = await item.file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
      const sha256 = bufferToHex(digest);

      const bitmap = await createImageBitmap(item.file);
      const width = bitmap.width;
      const height = bitmap.height;
      const {dhashHex, sharpness} = computeDHashAndSharpness(bitmap);
      bitmap.close();

      results.push({
        id: item.id,
        sha256,
        dhashHex,
        width,
        height,
        sharpness,
        size: item.file.size,
      });
    } catch (err) {
      results.push({
        id: item.id,
        sha256: '',
        dhashHex: '',
        width: 0,
        height: 0,
        sharpness: 0,
        size: item.file.size,
        error: err instanceof Error ? err.message : 'تعذر تحليل الصورة',
      });
    }

    const progressMsg: WorkerOutboundMessage = {
      type: 'progress',
      processed: i + 1,
      total: items.length,
      fileName: item.file.name,
    };
    self.postMessage(progressMsg);
  }

  const completeMsg: WorkerOutboundMessage = {
    type: 'complete',
    results,
  };
  self.postMessage(completeMsg);
};
