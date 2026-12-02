import {FFmpeg} from '@ffmpeg/ffmpeg';
import {fetchFile, toBlobURL} from '@ffmpeg/util';
import imageCompression from 'browser-image-compression';
import {getExtension, stripExtension} from '@/src/utils/format';

export type QualityPreset = 'ultra' | 'balanced' | 'high' | 'custom';
export type VideoFpsOption = 'original' | '60' | '30' | '24' | '15';
export type ResolutionOption = 'original' | '1080p' | '720p' | '480p' | 'custom';
export type ImageOutputFormat = 'original' | 'webp' | 'jpeg' | 'png' | 'avif';
export type VideoOutputFormat = 'mp4' | 'webm' | 'mov';

export interface CompressionOptions {
  qualityPreset: QualityPreset;
  customQualityPercent: number; // 10 - 98
  fps: VideoFpsOption;
  resolution: ResolutionOption;
  customScalePercent: number; // 20 - 100
  preserveAudioCopy: boolean;
  imageOutputFormat: ImageOutputFormat;
  videoOutputFormat: VideoOutputFormat;
}

export interface CompressionProgress {
  percent: number;
  stageLabel: string;
  detail?: string;
}

export interface CompressionResult {
  blob: Blob;
  outputFileName: string;
  mimeType: string;
  originalSize: number;
  compressedSize: number;
  width?: number;
  height?: number;
  durationSec?: number;
  audioSyncNote?: string;
  formatFallbackNote?: string;
}

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadPromise: Promise<FFmpeg> | null = null;

export async function getLoadedFFmpeg(
  onProgress?: (p: CompressionProgress) => void
): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }
  if (ffmpegLoadPromise) {
    return ffmpegLoadPromise;
  }

  ffmpegLoadPromise = (async () => {
    const ffmpeg = new FFmpeg();
    onProgress?.({
      percent: 5,
      stageLabel: 'جاري تهيئة نواة FFmpeg WebAssembly محلياً...',
      detail: 'يتم التحميل من ذاكرة التطبيق المحلية دون إنترنت',
    });

    try {
      const coreURL = await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript');
      const wasmURL = await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm');
      await ffmpeg.load({coreURL, wasmURL});
    } catch {
      const origin = window.location.origin;
      await ffmpeg.load({
        coreURL: new URL('/ffmpeg/ffmpeg-core.js', origin).href,
        wasmURL: new URL('/ffmpeg/ffmpeg-core.wasm', origin).href,
      });
    }
    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  try {
    return await ffmpegLoadPromise;
  } catch (err) {
    ffmpegLoadPromise = null;
    throw err;
  }
}

export function getPresetQualityPercent(
  preset: QualityPreset,
  customPercent: number
): number {
  switch (preset) {
    case 'ultra':
      return 90;
    case 'balanced':
      return 75;
    case 'high':
      return 50;
    case 'custom':
      return Math.min(98, Math.max(10, customPercent));
  }
}

function qualityPercentToCrf(qualityPercent: number): number {
  // 98% -> CRF 15 (visually lossless), 50% -> CRF 28, 10% -> CRF 38
  const clamped = Math.min(98, Math.max(10, qualityPercent));
  return Math.round(40 - (clamped / 100) * 25);
}

function parseTimeToSeconds(timeStr: string): number {
  const match = timeStr.match(/(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  return (
    parseInt(match[1], 10) * 3600 +
    parseInt(match[2], 10) * 60 +
    parseFloat(match[3])
  );
}

async function getImageDimensions(blob: Blob): Promise<{width: number; height: number}> {
  const bitmap = await createImageBitmap(blob);
  const dims = {width: bitmap.width, height: bitmap.height};
  bitmap.close();
  return dims;
}

export async function compressImageFile(
  file: File,
  options: CompressionOptions,
  onProgress: (p: CompressionProgress) => void
): Promise<CompressionResult> {
  const qualityPercent = getPresetQualityPercent(
    options.qualityPreset,
    options.customQualityPercent
  );
  const qFloat = qualityPercent / 100;

  onProgress({percent: 10, stageLabel: 'جاري قراءة أبعاد الصورة الأصلية...'});
  const origDims = await getImageDimensions(file);

  let targetWidth = origDims.width;
  let targetHeight = origDims.height;

  if (options.resolution === '1080p') {
    if (origDims.height > 1080 || origDims.width > 1920) {
      const ratio = Math.min(1920 / origDims.width, 1080 / origDims.height);
      targetWidth = Math.round(origDims.width * ratio);
      targetHeight = Math.round(origDims.height * ratio);
    }
  } else if (options.resolution === '720p') {
    if (origDims.height > 720 || origDims.width > 1280) {
      const ratio = Math.min(1280 / origDims.width, 720 / origDims.height);
      targetWidth = Math.round(origDims.width * ratio);
      targetHeight = Math.round(origDims.height * ratio);
    }
  } else if (options.resolution === '480p') {
    if (origDims.height > 480 || origDims.width > 854) {
      const ratio = Math.min(854 / origDims.width, 480 / origDims.height);
      targetWidth = Math.round(origDims.width * ratio);
      targetHeight = Math.round(origDims.height * ratio);
    }
  } else if (options.resolution === 'custom') {
    const scale = Math.min(100, Math.max(20, options.customScalePercent)) / 100;
    targetWidth = Math.max(16, Math.round(origDims.width * scale));
    targetHeight = Math.max(16, Math.round(origDims.height * scale));
  }

  let targetMime = file.type || 'image/jpeg';
  let ext = getExtension(file.name) || 'jpg';
  if (options.imageOutputFormat === 'webp') {
    targetMime = 'image/webp';
    ext = 'webp';
  } else if (options.imageOutputFormat === 'jpeg') {
    targetMime = 'image/jpeg';
    ext = 'jpg';
  } else if (options.imageOutputFormat === 'png') {
    targetMime = 'image/png';
    ext = 'png';
  } else if (options.imageOutputFormat === 'avif') {
    targetMime = 'image/avif';
    ext = 'avif';
  }

  let formatFallbackNote: string | undefined;

  // Step 1: Use browser-image-compression for chroma/bit-depth/EXIF-aware resize & pre-pass
  const maxDimension = Math.max(targetWidth, targetHeight);
  let outputBlob: Blob;

  if (targetMime === 'image/avif') {
    // Test native AVIF encoding support via OffscreenCanvas/Canvas
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('تعذر تهيئة محرك الرسم Canvas');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    bitmap.close();

    onProgress({percent: 55, stageLabel: 'جاري الترميز المحلي بصيغة AVIF...'});
    const avifBlob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), 'image/avif', qFloat)
    );

    if (avifBlob && avifBlob.type === 'image/avif') {
      outputBlob = avifBlob;
    } else {
      // Browser lacks native AVIF encoder -> gracefully encode WebP
      formatFallbackNote =
        'متصفحك لا يدعم ترميز AVIF محلياً عبر Canvas؛ تم التحويل تلقائياً إلى WebP عالي الكفاءة.';
      targetMime = 'image/webp';
      ext = 'webp';
      const webpBlob = await new Promise<Blob | null>((res) =>
        canvas.toBlob((b) => res(b), 'image/webp', qFloat)
      );
      if (!webpBlob) throw new Error('فشل ترميز الصورة بصيغة WebP');
      outputBlob = webpBlob;
    }
  } else {
    outputBlob = await imageCompression(file, {
      maxWidthOrHeight: maxDimension,
      initialQuality: qFloat,
      useWebWorker: true,
      libURL: new URL('/vendor/browser-image-compression.js', window.location.origin)
        .href,
      fileType: targetMime,
      preserveExif: false,
      alwaysKeepResolution:
        targetWidth === origDims.width && targetHeight === origDims.height,
      onProgress: (pct) => {
        onProgress({
          percent: Math.min(96, Math.max(12, Math.round(pct))),
          stageLabel: 'جاري ضغط الصورة وتحسين التدرج اللوني محلياً...',
        });
      },
    });
  }

  const finalDims = await getImageDimensions(outputBlob);
  onProgress({percent: 100, stageLabel: 'اكتمل ضغط الصورة بنجاح'});

  return {
    blob: outputBlob,
    outputFileName: `${stripExtension(file.name)}_compressed.${ext}`,
    mimeType: outputBlob.type || targetMime,
    originalSize: file.size,
    compressedSize: outputBlob.size,
    width: finalDims.width,
    height: finalDims.height,
    formatFallbackNote,
  };
}

export async function compressVideoFile(
  file: File,
  options: CompressionOptions,
  onProgress: (p: CompressionProgress) => void
): Promise<CompressionResult> {
  const ffmpeg = await getLoadedFFmpeg(onProgress);

  const inputExt = getExtension(file.name) || 'mp4';
  const inputVirtualName = `input_${Date.now()}.${inputExt}`;
  const outputFormat = options.videoOutputFormat;
  const outputVirtualName = `output_${Date.now()}.${outputFormat}`;

  onProgress({
    percent: 12,
    stageLabel: 'جاري تحميل الفيديو إلى ذاكرة المعالج المحلية...',
  });

  await ffmpeg.writeFile(inputVirtualName, await fetchFile(file));

  let durationSec = 0;
  let lastLoggedError = '';

  const logHandler = ({message}: {message: string}) => {
    if (message.includes('Duration:')) {
      const dMatch = message.match(/Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/);
      if (dMatch) {
        durationSec = parseTimeToSeconds(dMatch[1]);
      }
    }
    if (message.includes('time=') && durationSec > 0) {
      const tMatch = message.match(/time=(\d+:\d+:\d+(?:\.\d+)?)/);
      if (tMatch) {
        const cur = parseTimeToSeconds(tMatch[1]);
        const pct = Math.min(97, Math.max(15, Math.round((cur / durationSec) * 82 + 15)));
        onProgress({
          percent: pct,
          stageLabel: 'جاري ضغط الفيديو ومزامنة الصوت...',
          detail: `${cur.toFixed(1)}s / ${durationSec.toFixed(1)}s`,
        });
      }
    }
    if (
      message.toLowerCase().includes('error') ||
      message.toLowerCase().includes('could not')
    ) {
      lastLoggedError = message;
    }
  };

  const progressHandler = ({progress}: {progress: number}) => {
    if (Number.isFinite(progress) && progress > 0 && progress <= 1) {
      const pct = Math.min(98, Math.max(15, Math.round(progress * 83 + 15)));
      onProgress({
        percent: pct,
        stageLabel: 'جاري تشفير الإطارات مع قفل تزامن الصوت...',
      });
    }
  };

  ffmpeg.on('log', logHandler);
  ffmpeg.on('progress', progressHandler);

  try {
    const qualityPercent = getPresetQualityPercent(
      options.qualityPreset,
      options.customQualityPercent
    );
    const crf = qualityPercentToCrf(qualityPercent);

    // Build video filters (always enforce divisible-by-2 dimensions for H.264/VP9)
    const vfParts: string[] = [];
    if (options.resolution === '1080p') {
      vfParts.push("scale=-2:'min(1080,ih)'");
    } else if (options.resolution === '720p') {
      vfParts.push("scale=-2:'min(720,ih)'");
    } else if (options.resolution === '480p') {
      vfParts.push("scale=-2:'min(480,ih)'");
    } else if (options.resolution === 'custom') {
      const scale = Math.min(100, Math.max(20, options.customScalePercent)) / 100;
      vfParts.push(
        `scale=trunc(iw*${scale.toFixed(2)}/2)*2:trunc(ih*${scale.toFixed(2)}/2)*2`
      );
    } else {
      vfParts.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    }

    const baseVideoArgs: string[] = [
      '-fflags',
      '+genpts',
      '-i',
      inputVirtualName,
      '-vf',
      vfParts.join(','),
    ];

    if (options.fps !== 'original') {
      baseVideoArgs.push('-vsync', 'cfr', '-r', options.fps);
    }

    if (outputFormat === 'webm') {
      baseVideoArgs.push(
        '-c:v',
        'libvpx',
        '-crf',
        String(Math.min(45, crf + 4)),
        '-b:v',
        '0',
        '-deadline',
        'realtime',
        '-cpu-used',
        '4'
      );
    } else {
      baseVideoArgs.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        String(crf),
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart'
      );
    }

    let audioSyncNote = '';
    let exitCode = 1;

    if (options.preserveAudioCopy) {
      const copyArgs = [
        ...baseVideoArgs,
        '-c:a',
        'copy',
        '-avoid_negative_ts',
        'make_zero',
        '-y',
        outputVirtualName,
      ];
      exitCode = await ffmpeg.exec(copyArgs);
      if (exitCode === 0) {
        audioSyncNote =
          'تم نسخ مسار الصوت الأصلي مباشرة (-c:a copy) مع قفل الطوابع الزمنية لمنع أي تأخير.';
      }
    }

    if (!options.preserveAudioCopy || exitCode !== 0) {
      const audioCodecArgs =
        outputFormat === 'webm'
          ? ['-c:a', 'libopus', '-b:a', '160k']
          : ['-c:a', 'aac', '-b:a', '192k'];

      const syncedArgs = [
        ...baseVideoArgs,
        ...audioCodecArgs,
        '-af',
        'aresample=async=1:first_pts=0',
        '-avoid_negative_ts',
        'make_zero',
        '-y',
        outputVirtualName,
      ];
      exitCode = await ffmpeg.exec(syncedArgs);
      if (exitCode !== 0) {
        throw new Error(
          lastLoggedError || `فشل معالج FFmpeg أثناء ضغط الفيديو (رمز الخطأ ${exitCode}).`
        );
      }
      audioSyncNote = options.preserveAudioCopy
        ? 'تمت إعادة ترميز الصوت بمحاذاة زمنية دقيقة (aresample async=1) لتوافق الحاوية دون أي فقدان للتزامن.'
        : 'تم ترميز الصوت بجودة عالية مع قفل التزامن الزمني (first_pts=0).';
    }

    onProgress({percent: 99, stageLabel: 'جاري قراءة الملف المضغوط النهائي...'});
    const rawData = await ffmpeg.readFile(outputVirtualName);
    const uint8 =
      rawData instanceof Uint8Array
        ? new Uint8Array(rawData)
        : new TextEncoder().encode(rawData as string);

    const mimeMap: Record<VideoOutputFormat, string> = {
      mp4: 'video/mp4',
      webm: 'video/webm',
      mov: 'video/quicktime',
    };
    const mimeType = mimeMap[outputFormat];
    const blob = new Blob([uint8], {type: mimeType});

    onProgress({percent: 100, stageLabel: 'اكتمل ضغط الفيديو بنجاح'});

    return {
      blob,
      outputFileName: `${stripExtension(file.name)}_compressed.${outputFormat}`,
      mimeType,
      originalSize: file.size,
      compressedSize: blob.size,
      durationSec: durationSec || undefined,
      audioSyncNote,
    };
  } finally {
    ffmpeg.off('log', logHandler);
    ffmpeg.off('progress', progressHandler);
    try {
      await ffmpeg.deleteFile(inputVirtualName);
    } catch {
      // ignore cleanup errors
    }
    try {
      await ffmpeg.deleteFile(outputVirtualName);
    } catch {
      // ignore cleanup errors
    }
  }
}
