import {PDFDocument} from 'pdf-lib';
import {stripExtension} from '@/src/utils/format';

export type ImageQualityPreset = 'standard' | 'ultra_2k' | 'print_4k';

export interface EnhanceOptions {
  qualityPreset: ImageQualityPreset;
  denoisePercent: number; // 0 - 100 (Bilateral edge-preserving denoise)
  sharpnessPercent: number; // 0 - 100 (Adaptive unsharp mask)
  microContrastPercent: number; // 0 - 100
}

export interface EnhanceProgress {
  percent: number;
  stageLabel: string;
  etaSeconds?: number;
}

export interface VerifiedPngMetadata {
  format: 'PNG';
  bitDepthLabel: string;
  dpiX: number;
  dpiY: number;
  pixelsPerMeterX: number;
  pixelsPerMeterY: number;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  scaleApplied: number;
  fileSize: number;
  physVerified: boolean;
}

export interface EnhancedImageResult {
  pngBlob: Blob;
  pngBytes: Uint8Array;
  previewUrl: string;
  outputFileName: string;
  metadata: VerifiedPngMetadata;
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const DPI_300_PIXELS_PER_METER = 11811; // Math.round(300 / 0.0254)

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function writeUint32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function buildPhysChunk(ppmX: number, ppmY: number): Uint8Array {
  const chunk = new Uint8Array(21);
  writeUint32BE(chunk, 0, 9);
  chunk[4] = 0x70; // p
  chunk[5] = 0x48; // H
  chunk[6] = 0x59; // Y
  chunk[7] = 0x73; // s
  writeUint32BE(chunk, 8, ppmX);
  writeUint32BE(chunk, 12, ppmY);
  chunk[16] = 1; // meters

  const crc = crc32(chunk.subarray(4, 17));
  writeUint32BE(chunk, 17, crc);
  return chunk;
}

export function injectPng300DpiPhysChunk(pngBytes: Uint8Array): Uint8Array {
  for (let i = 0; i < 8; i++) {
    if (pngBytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error('ملف الإخراج ليس بصيغة PNG صالحة.');
    }
  }

  const chunks: Uint8Array[] = [PNG_SIGNATURE];
  const physChunk = buildPhysChunk(
    DPI_300_PIXELS_PER_METER,
    DPI_300_PIXELS_PER_METER
  );

  let offset = 8;
  let physInserted = false;

  while (offset + 12 <= pngBytes.length) {
    const length = readUint32BE(pngBytes, offset);
    const totalChunkSize = 12 + length;
    if (offset + totalChunkSize > pngBytes.length) {
      throw new Error('بنية ملف PNG غير مكتملة.');
    }
    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );

    if (type !== 'pHYs') {
      chunks.push(pngBytes.subarray(offset, offset + totalChunkSize));
    }

    if (type === 'IHDR' && !physInserted) {
      chunks.push(physChunk);
      physInserted = true;
    }

    offset += totalChunkSize;
    if (type === 'IEND') break;
  }

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function verifyPngMetadata(
  pngBytes: Uint8Array,
  originalWidth = 0,
  originalHeight = 0,
  scaleApplied = 1
): VerifiedPngMetadata {
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let ppmX = 0;
  let ppmY = 0;
  let unit = 0;
  let physVerified = false;

  let offset = 8;
  while (offset + 12 <= pngBytes.length) {
    const length = readUint32BE(pngBytes, offset);
    const totalChunkSize = 12 + length;
    if (offset + totalChunkSize > pngBytes.length) break;

    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );

    const dataOffset = offset + 8;
    if (type === 'IHDR' && length >= 13) {
      width = readUint32BE(pngBytes, dataOffset);
      height = readUint32BE(pngBytes, dataOffset + 4);
      bitDepth = pngBytes[dataOffset + 8];
      colorType = pngBytes[dataOffset + 9];
    } else if (type === 'pHYs' && length === 9) {
      ppmX = readUint32BE(pngBytes, dataOffset);
      ppmY = readUint32BE(pngBytes, dataOffset + 4);
      unit = pngBytes[dataOffset + 8];
      physVerified =
        unit === 1 &&
        ppmX === DPI_300_PIXELS_PER_METER &&
        ppmY === DPI_300_PIXELS_PER_METER;
    } else if (type === 'IEND') {
      break;
    }
    offset += totalChunkSize;
  }

  const channels =
    colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const totalBits = bitDepth * channels;
  const dpiX = unit === 1 ? Math.round(ppmX * 0.0254) : 72;
  const dpiY = unit === 1 ? Math.round(ppmY * 0.0254) : 72;

  return {
    format: 'PNG',
    bitDepthLabel: `${totalBits}-bit`,
    dpiX,
    dpiY,
    pixelsPerMeterX: ppmX,
    pixelsPerMeterY: ppmY,
    width,
    height,
    originalWidth: originalWidth || width,
    originalHeight: originalHeight || height,
    scaleApplied,
    fileSize: pngBytes.length,
    physVerified,
  };
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function computeEta(startTimeMs: number, percent: number): number | undefined {
  if (percent <= 4 || percent >= 100) return undefined;
  const elapsedSec = (performance.now() - startTimeMs) / 1000;
  if (elapsedSec < 0.3) return undefined;
  const remaining = elapsedSec * ((100 - percent) / percent);
  return Math.max(1, Math.round(remaining));
}

/**
 * Edge-Preserving 5x5 Bilateral Denoise Filter on RGBA ImageData
 * Uses precomputed spatial and range Gaussian lookup tables for fast, non-blocking execution.
 */
async function applyBilateralDenoise(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  denoisePercent: number,
  onSliceProgress: (frac: number) => void
): Promise<Uint8ClampedArray> {
  if (denoisePercent <= 0) return new Uint8ClampedArray(src);

  const out = new Uint8ClampedArray(src.length);
  const radius = 2; // 5x5 window
  const sigmaSpace = 1.4 + (denoisePercent / 100) * 1.4;
  const sigmaColor = 12 + (denoisePercent / 100) * 34;

  const twoSigmaSpaceSq = 2 * sigmaSpace * sigmaSpace;
  const twoSigmaColorSq = 2 * sigmaColor * sigmaColor;

  // Spatial kernel (5x5 = 25 weights)
  const spatialWeights = new Float32Array(25);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      spatialWeights[(dy + radius) * 5 + (dx + radius)] = Math.exp(
        -(dx * dx + dy * dy) / twoSigmaSpaceSq
      );
    }
  }

  // Range kernel LUT for squared RGB distance (max 3 * 255^2 = 195075, quantize by / 4)
  const lutSize = 48770;
  const rangeLut = new Float32Array(lutSize);
  for (let i = 0; i < lutSize; i++) {
    rangeLut[i] = Math.exp(-(i * 4) / twoSigmaColorSq);
  }

  const chunkRows = 48;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cIdx = (y * width + x) * 4;
      const cr = src[cIdx];
      const cg = src[cIdx + 1];
      const cb = src[cIdx + 2];

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy < 0 ? 0 : y + dy >= height ? height - 1 : y + dy;
        const rowOff = ny * width;
        const sRow = (dy + radius) * 5;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx < 0 ? 0 : x + dx >= width ? width - 1 : x + dx;
          const nIdx = (rowOff + nx) * 4;
          const nr = src[nIdx];
          const ng = src[nIdx + 1];
          const nb = src[nIdx + 2];

          const dr = nr - cr;
          const dg = ng - cg;
          const db = nb - cb;
          const distSq = (dr * dr + dg * dg + db * db) >> 2;
          const rw = distSq < lutSize ? rangeLut[distSq] : 0;
          const w = spatialWeights[sRow + (dx + radius)] * rw;

          sumR += nr * w;
          sumG += ng * w;
          sumB += nb * w;
          sumW += w;
        }
      }

      const invW = sumW > 0 ? 1 / sumW : 1;
      out[cIdx] = Math.round(sumR * invW);
      out[cIdx + 1] = Math.round(sumG * invW);
      out[cIdx + 2] = Math.round(sumB * invW);
      out[cIdx + 3] = src[cIdx + 3];
    }

    if (y % chunkRows === 0) {
      onSliceProgress(y / height);
      await yieldFrame();
    }
  }
  onSliceProgress(1);
  return out;
}

function lanczos3Kernel(x: number): number {
  if (x === 0) return 1;
  const absX = Math.abs(x);
  if (absX >= 3) return 0;
  const piX = Math.PI * absX;
  return (Math.sin(piX) * Math.sin(piX / 3)) / ((piX * piX) / 3);
}

/**
 * Separable 2-Pass Lanczos-3 Resampler (Horizontal -> Vertical)
 */
async function lanczos3Resize(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  onSliceProgress: (frac: number) => void
): Promise<Uint8ClampedArray> {
  if (srcW === dstW && srcH === dstH) {
    onSliceProgress(1);
    return new Uint8ClampedArray(src);
  }

  // Pass 1: Horizontal srcW -> dstW (stored in Float32Array to avoid rounding quantization)
  const temp = new Float32Array(dstW * srcH * 4);
  const scaleX = srcW / dstW;
  const supportX = scaleX > 1 ? 3 * scaleX : 3;
  const invScaleX = scaleX > 1 ? 1 / scaleX : 1;

  // Precompute horizontal filter taps
  const hStarts = new Int32Array(dstW);
  const hCounts = new Int32Array(dstW);
  const maxTapsX = Math.ceil(supportX * 2) + 2;
  const hWeights = new Float32Array(dstW * maxTapsX);

  for (let x = 0; x < dstW; x++) {
    const center = (x + 0.5) * scaleX - 0.5;
    const start = Math.max(0, Math.floor(center - supportX));
    const end = Math.min(srcW - 1, Math.ceil(center + supportX));
    hStarts[x] = start;
    const count = end - start + 1;
    hCounts[x] = count;

    let wSum = 0;
    const base = x * maxTapsX;
    for (let i = 0; i < count; i++) {
      const w = lanczos3Kernel((start + i - center) * invScaleX);
      hWeights[base + i] = w;
      wSum += w;
    }
    if (wSum !== 0) {
      const invSum = 1 / wSum;
      for (let i = 0; i < count; i++) {
        hWeights[base + i] *= invSum;
      }
    }
  }

  for (let y = 0; y < srcH; y++) {
    const srcRow = y * srcW * 4;
    const dstRow = y * dstW * 4;
    for (let x = 0; x < dstW; x++) {
      const start = hStarts[x];
      const count = hCounts[x];
      const wBase = x * maxTapsX;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let i = 0; i < count; i++) {
        const w = hWeights[wBase + i];
        const sIdx = srcRow + (start + i) * 4;
        r += src[sIdx] * w;
        g += src[sIdx + 1] * w;
        b += src[sIdx + 2] * w;
        a += src[sIdx + 3] * w;
      }
      const dIdx = dstRow + x * 4;
      temp[dIdx] = r;
      temp[dIdx + 1] = g;
      temp[dIdx + 2] = b;
      temp[dIdx + 3] = a;
    }
    if (y % 64 === 0) {
      onSliceProgress((y / srcH) * 0.45);
      await yieldFrame();
    }
  }

  // Pass 2: Vertical srcH -> dstH
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const scaleY = srcH / dstH;
  const supportY = scaleY > 1 ? 3 * scaleY : 3;
  const invScaleY = scaleY > 1 ? 1 / scaleY : 1;

  const vStarts = new Int32Array(dstH);
  const vCounts = new Int32Array(dstH);
  const maxTapsY = Math.ceil(supportY * 2) + 2;
  const vWeights = new Float32Array(dstH * maxTapsY);

  for (let y = 0; y < dstH; y++) {
    const center = (y + 0.5) * scaleY - 0.5;
    const start = Math.max(0, Math.floor(center - supportY));
    const end = Math.min(srcH - 1, Math.ceil(center + supportY));
    vStarts[y] = start;
    const count = end - start + 1;
    vCounts[y] = count;

    let wSum = 0;
    const base = y * maxTapsY;
    for (let i = 0; i < count; i++) {
      const w = lanczos3Kernel((start + i - center) * invScaleY);
      vWeights[base + i] = w;
      wSum += w;
    }
    if (wSum !== 0) {
      const invSum = 1 / wSum;
      for (let i = 0; i < count; i++) {
        vWeights[base + i] *= invSum;
      }
    }
  }

  for (let y = 0; y < dstH; y++) {
    const start = vStarts[y];
    const count = vCounts[y];
    const wBase = y * maxTapsY;
    const outRow = y * dstW * 4;

    for (let x = 0; x < dstW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      const xOff = x * 4;
      for (let i = 0; i < count; i++) {
        const w = vWeights[wBase + i];
        const tIdx = (start + i) * dstW * 4 + xOff;
        r += temp[tIdx] * w;
        g += temp[tIdx + 1] * w;
        b += temp[tIdx + 2] * w;
        a += temp[tIdx + 3] * w;
      }
      const oIdx = outRow + xOff;
      out[oIdx] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
      out[oIdx + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
      out[oIdx + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
      out[oIdx + 3] = a < 0 ? 0 : a > 255 ? 255 : Math.round(a);
    }

    if (y % 64 === 0) {
      onSliceProgress(0.45 + (y / dstH) * 0.55);
      await yieldFrame();
    }
  }

  onSliceProgress(1);
  return out;
}

async function applyAdaptiveUnsharpAndMicroContrast(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  sharpnessPercent: number,
  microContrastPercent: number,
  onSliceProgress: (frac: number) => void
): Promise<Uint8ClampedArray> {
  const len = data.length;
  const out = new Uint8ClampedArray(data);
  const sharpAmount = (sharpnessPercent / 100) * 1.25;
  const contrastFactor = 1 + (microContrastPercent / 100) * 0.3;

  if (sharpAmount <= 0.01 && contrastFactor <= 1.001) {
    onSliceProgress(1);
    return out;
  }

  const blurred = sharpAmount > 0.01 ? new Uint8ClampedArray(len) : null;
  if (blurred) {
    for (let y = 0; y < height; y++) {
      const ym1 = y > 0 ? y - 1 : 0;
      const yp1 = y < height - 1 ? y + 1 : height - 1;
      for (let x = 0; x < width; x++) {
        const xm1 = x > 0 ? x - 1 : 0;
        const xp1 = x < width - 1 ? x + 1 : width - 1;
        const idx = (y * width + x) * 4;
        const tl = (ym1 * width + xm1) * 4;
        const t = (ym1 * width + x) * 4;
        const tr = (ym1 * width + xp1) * 4;
        const l = (y * width + xm1) * 4;
        const r = (y * width + xp1) * 4;
        const bl = (yp1 * width + xm1) * 4;
        const b = (yp1 * width + x) * 4;
        const br = (yp1 * width + xp1) * 4;

        for (let c = 0; c < 3; c++) {
          blurred[idx + c] =
            (data[tl + c] +
              2 * data[t + c] +
              data[tr + c] +
              2 * data[l + c] +
              4 * data[idx + c] +
              2 * data[r + c] +
              data[bl + c] +
              2 * data[b + c] +
              data[br + c]) >>
            4;
        }
        blurred[idx + 3] = data[idx + 3];
      }
      if (y % 96 === 0) {
        onSliceProgress((y / height) * 0.5);
        await yieldFrame();
      }
    }
  }

  for (let y = 0; y < height; y++) {
    const rowStart = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = rowStart + x * 4;
      for (let c = 0; c < 3; c++) {
        const orig = data[i + c];
        let val = orig;
        if (blurred) {
          const diff = orig - blurred[i + c];
          // Adaptive edge boost: protect smooth areas (threshold=3) and limit halo clipping
          if (Math.abs(diff) >= 3) {
            val = orig + sharpAmount * diff;
          }
        }
        if (contrastFactor > 1.001) {
          val = (val - 128) * contrastFactor + 128;
        }
        out[i + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
    }
    if (y % 96 === 0) {
      onSliceProgress(0.5 + (y / height) * 0.5);
      await yieldFrame();
    }
  }

  onSliceProgress(1);
  return out;
}

export async function enhanceImageTo300DpiPng(
  file: File,
  options: EnhanceOptions,
  onProgress: (prog: EnhanceProgress) => void
): Promise<EnhancedImageResult> {
  const startMs = performance.now();

  onProgress({
    percent: 4,
    stageLabel: 'جاري فك ترميز الصورة الأصلية بأعلى عمق لوني...',
  });
  const bitmap = await createImageBitmap(file);
  const origW = bitmap.width;
  const origH = bitmap.height;

  const desiredScale =
    options.qualityPreset === 'print_4k'
      ? 4
      : options.qualityPreset === 'ultra_2k'
      ? 2
      : 1;

  // Browser canvas/RAM safety ceiling (max 4096px edge on 4x/2x for mobile stability)
  const maxSafeDim = options.qualityPreset === 'print_4k' ? 4608 : 4096;
  let targetW = origW * desiredScale;
  let targetH = origH * desiredScale;

  if (desiredScale > 1 && (targetW > maxSafeDim || targetH > maxSafeDim)) {
    const capScale = Math.min(maxSafeDim / origW, maxSafeDim / origH);
    if (capScale >= 1) {
      targetW = Math.round(origW * capScale);
      targetH = Math.round(origH * capScale);
    } else {
      targetW = origW;
      targetH = origH;
    }
  }

  const effectiveScale = Number((targetW / origW).toFixed(2));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = origW;
  srcCanvas.height = origH;
  const srcCtx = srcCanvas.getContext('2d', {willReadFrequently: true});
  if (!srcCtx) {
    bitmap.close();
    throw new Error('تعذر تهيئة سياق الرسم ثنائي الأبعاد.');
  }
  srcCtx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const srcImageData = srcCtx.getImageData(0, 0, origW, origH);

  // Stage 1: Bilateral Edge-Preserving Denoise (5% -> 35%)
  const denoised = await applyBilateralDenoise(
    srcImageData.data,
    origW,
    origH,
    options.denoisePercent,
    (frac) => {
      const pct = Math.round(5 + frac * 30);
      onProgress({
        percent: pct,
        stageLabel: '1/4 إزالة الضوضاء وتنعيم الحواف (Bilateral Denoise)...',
        etaSeconds: computeEta(startMs, pct),
      });
    }
  );

  // Stage 2: Real Lanczos-3 Resampling (35% -> 68%)
  const upscaled = await lanczos3Resize(
    denoised,
    origW,
    origH,
    targetW,
    targetH,
    (frac) => {
      const pct = Math.round(35 + frac * 33);
      onProgress({
        percent: pct,
        stageLabel:
          effectiveScale > 1
            ? `2/4 تكبير الدقة بخوارزمية Lanczos-3 (${effectiveScale}x)...`
            : '2/4 تجهيز مصفوفة الأبعاد القياسية...',
        etaSeconds: computeEta(startMs, pct),
      });
    }
  );

  // Stage 3: Adaptive Unsharp Mask & Micro-Contrast (68% -> 88%)
  const sharpened = await applyAdaptiveUnsharpAndMicroContrast(
    upscaled,
    targetW,
    targetH,
    options.sharpnessPercent,
    options.microContrastPercent,
    (frac) => {
      const pct = Math.round(68 + frac * 20);
      onProgress({
        percent: pct,
        stageLabel: '3/4 استعادة التفاصيل الدقيقة والتباين (Adaptive Unsharp)...',
        etaSeconds: computeEta(startMs, pct),
      });
    }
  );

  // Stage 4: Lossless PNG encoding + Binary 300 DPI pHYs injection (88% -> 100%)
  onProgress({
    percent: 90,
    stageLabel: '4/4 الترميز غير المضغوط PNG وحقن ترويسة 300 DPI...',
    etaSeconds: computeEta(startMs, 90),
  });

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('تعذر تهيئة لوحة الإخراج.');
  outCtx.putImageData(
    new ImageData(new Uint8ClampedArray(sharpened), targetW, targetH),
    0,
    0
  );

  const rawPngBlob = await new Promise<Blob | null>((res) =>
    outCanvas.toBlob((b) => res(b), 'image/png')
  );
  if (!rawPngBlob) {
    throw new Error('فشل توليد ملف PNG من اللوحة.');
  }

  const rawArrayBuffer = await rawPngBlob.arrayBuffer();
  const injectedBytes = injectPng300DpiPhysChunk(new Uint8Array(rawArrayBuffer));
  const metadata = verifyPngMetadata(injectedBytes, origW, origH, effectiveScale);

  const safeCopy = new Uint8Array(injectedBytes);
  const pngBlob = new Blob([safeCopy], {type: 'image/png'});
  const previewUrl = URL.createObjectURL(pngBlob);

  onProgress({
    percent: 100,
    stageLabel: 'اكتمل التحسين وحقن ترويسة 300 DPI بنجاح',
  });

  return {
    pngBlob,
    pngBytes: injectedBytes,
    previewUrl,
    outputFileName: `${stripExtension(file.name)}_${targetW}x${targetH}_300dpi.png`,
    metadata,
  };
}

export async function exportEnhancedPngToPdf(
  enhanced: EnhancedImageResult
): Promise<{pdfBlob: Blob; outputFileName: string}> {
  const pdfDoc = await PDFDocument.create();
  const embeddedPng = await pdfDoc.embedPng(enhanced.pngBytes);

  const pageWidthPt = (enhanced.metadata.width / 300) * 72;
  const pageHeightPt = (enhanced.metadata.height / 300) * 72;

  const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
  page.drawImage(embeddedPng, {
    x: 0,
    y: 0,
    width: pageWidthPt,
    height: pageHeightPt,
  });

  pdfDoc.setTitle(stripExtension(enhanced.outputFileName));
  pdfDoc.setProducer('Naqaa Media Pro Offline 300 DPI Engine');

  const pdfBytes = await pdfDoc.save();
  const pdfBlob = new Blob([new Uint8Array(pdfBytes)], {
    type: 'application/pdf',
  });

  return {
    pdfBlob,
    outputFileName: `${stripExtension(enhanced.outputFileName)}.pdf`,
  };
}
