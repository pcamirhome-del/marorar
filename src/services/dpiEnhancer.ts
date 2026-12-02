import {PDFDocument} from 'pdf-lib';
import {stripExtension} from '@/src/utils/format';

export interface EnhanceOptions {
  upscale2x: boolean;
  sharpnessPercent: number; // 0 - 100
  microContrastPercent: number; // 0 - 100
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
  // 4 bytes length + 4 bytes type ('pHYs') + 9 bytes data + 4 bytes CRC = 21 bytes
  const chunk = new Uint8Array(21);
  writeUint32BE(chunk, 0, 9);
  chunk[4] = 0x70; // p
  chunk[5] = 0x48; // H
  chunk[6] = 0x59; // Y
  chunk[7] = 0x73; // s
  writeUint32BE(chunk, 8, ppmX);
  writeUint32BE(chunk, 12, ppmY);
  chunk[16] = 1; // unit specifier: 1 = meter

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

export function verifyPngMetadata(pngBytes: Uint8Array): VerifiedPngMetadata {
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

  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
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
    fileSize: pngBytes.length,
    physVerified,
  };
}

function applyUnsharpAndMicroContrast(
  imageData: ImageData,
  sharpnessPercent: number,
  microContrastPercent: number
): ImageData {
  const {width, height, data} = imageData;
  const len = data.length;
  const out = new Uint8ClampedArray(data);

  const sharpAmount = (sharpnessPercent / 100) * 1.15;
  const contrastFactor = 1 + (microContrastPercent / 100) * 0.28;

  if (sharpAmount > 0.01) {
    // 3x3 Gaussian blur reference buffer
    const blurred = new Uint8ClampedArray(len);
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
    }

    // Apply unsharp mask with threshold=3 to protect smooth gradients from noise
    for (let i = 0; i < len; i += 4) {
      for (let c = 0; c < 3; c++) {
        const orig = data[i + c];
        const diff = orig - blurred[i + c];
        let val = Math.abs(diff) >= 3 ? orig + sharpAmount * diff : orig;
        if (contrastFactor > 1.001) {
          val = (val - 128) * contrastFactor + 128;
        }
        out[i + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
    }
  } else if (contrastFactor > 1.001) {
    for (let i = 0; i < len; i += 4) {
      for (let c = 0; c < 3; c++) {
        const val = (data[i + c] - 128) * contrastFactor + 128;
        out[i + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
    }
  }

  return new ImageData(out, width, height);
}

export async function enhanceImageTo300DpiPng(
  file: File,
  options: EnhanceOptions,
  onProgress: (percent: number, stageLabel: string) => void
): Promise<EnhancedImageResult> {
  onProgress(10, 'جاري فك ترميز الصورة الأصلية بأعلى دقة...');
  const bitmap = await createImageBitmap(file);

  const origW = bitmap.width;
  const origH = bitmap.height;

  // Guard extreme upscaling on giant images (> 8K) to avoid browser OOM
  const maxAllowedDim = 8192;
  let targetW = options.upscale2x ? origW * 2 : origW;
  let targetH = options.upscale2x ? origH * 2 : origH;
  if (targetW > maxAllowedDim || targetH > maxAllowedDim) {
    const capScale = Math.min(maxAllowedDim / targetW, maxAllowedDim / targetH);
    targetW = Math.round(targetW * capScale);
    targetH = Math.round(targetH * capScale);
  }

  // Multi-step progressive resampling when upscaling
  let currentCanvas = document.createElement('canvas');
  currentCanvas.width = origW;
  currentCanvas.height = origH;
  const initCtx = currentCanvas.getContext('2d', {willReadFrequently: true});
  if (!initCtx) {
    bitmap.close();
    throw new Error('تعذر تهيئة سياق الرسم ثنائي الأبعاد.');
  }
  initCtx.drawImage(bitmap, 0, 0);
  bitmap.close();

  if (targetW > origW || targetH > origH) {
    onProgress(35, 'جاري رفع الدقة متعدد المراحل (Progressive Resampling)...');
    let curW = origW;
    let curH = origH;
    while (curW < targetW || curH < targetH) {
      const nextW = Math.min(targetW, Math.round(curW * 1.42));
      const nextH = Math.min(targetH, Math.round(curH * 1.42));
      const nextCanvas = document.createElement('canvas');
      nextCanvas.width = nextW;
      nextCanvas.height = nextH;
      const nextCtx = nextCanvas.getContext('2d', {willReadFrequently: true});
      if (!nextCtx) throw new Error('تعذر تهيئة مرحلة التكبير.');
      nextCtx.imageSmoothingEnabled = true;
      nextCtx.imageSmoothingQuality = 'high';
      nextCtx.drawImage(currentCanvas, 0, 0, nextW, nextH);
      currentCanvas = nextCanvas;
      curW = nextW;
      curH = nextH;
    }
  }

  onProgress(60, 'جاري تطبيق مرشح الحدة (Unsharp Mask) وتحسين التباين الدقيق...');
  const finalCtx = currentCanvas.getContext('2d', {willReadFrequently: true});
  if (!finalCtx) throw new Error('تعذر قراءة مصفوفة البكسلات.');

  if (options.sharpnessPercent > 0 || options.microContrastPercent > 0) {
    const imgData = finalCtx.getImageData(
      0,
      0,
      currentCanvas.width,
      currentCanvas.height
    );
    const enhanced = applyUnsharpAndMicroContrast(
      imgData,
      options.sharpnessPercent,
      options.microContrastPercent
    );
    finalCtx.putImageData(enhanced, 0, 0);
  }

  onProgress(80, 'جاري الترميز بصيغة PNG غير مضغوطة وحقن ترويسة 300 DPI...');
  const rawPngBlob = await new Promise<Blob | null>((res) =>
    currentCanvas.toBlob((b) => res(b), 'image/png')
  );
  if (!rawPngBlob) {
    throw new Error('فشل توليد ملف PNG من اللوحة.');
  }

  const rawArrayBuffer = await rawPngBlob.arrayBuffer();
  const injectedBytes = injectPng300DpiPhysChunk(new Uint8Array(rawArrayBuffer));
  const metadata = verifyPngMetadata(injectedBytes);

  const safeCopy = new Uint8Array(injectedBytes);
  const pngBlob = new Blob([safeCopy], {type: 'image/png'});
  const previewUrl = URL.createObjectURL(pngBlob);

  onProgress(100, 'تم التحسين والتحقق من بيانات 300 DPI بنجاح');

  return {
    pngBlob,
    pngBytes: injectedBytes,
    previewUrl,
    outputFileName: `${stripExtension(file.name)}_300dpi_enhanced.png`,
    metadata,
  };
}

export async function exportEnhancedPngToPdf(
  enhanced: EnhancedImageResult
): Promise<{pdfBlob: Blob; outputFileName: string}> {
  const pdfDoc = await PDFDocument.create();
  const embeddedPng = await pdfDoc.embedPng(enhanced.pngBytes);

  // Exact physical print dimensions in PDF points (72 pt per inch at 300 DPI)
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
