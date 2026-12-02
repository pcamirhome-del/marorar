import {fetchFile} from '@ffmpeg/util';
import {getLoadedFFmpeg} from '@/src/services/mediaCompressor';
import {getExtension, stripExtension} from '@/src/utils/format';

export type VideoUpscaleTarget = 'original' | '1080p' | '2k' | '4k';
export type SlowMoSpeed = 0.75 | 0.5 | 0.25;
export type SlowMoFps = 60 | 30;
export type SlowMoInterpolationMode = 'mci' | 'blend';
export type SlowMoAudioMode = 'atempo' | 'mute';

export interface VideoQualityOptions {
  upscaleTarget: VideoUpscaleTarget;
  enableDenoise: boolean;
  enableSharpen: boolean;
  slowMoEnabled: boolean;
  slowMoSpeed: SlowMoSpeed;
  slowMoFps: SlowMoFps;
  interpolationMode: SlowMoInterpolationMode;
  slowMoAudioMode: SlowMoAudioMode;
}

export interface VideoEnhanceProgress {
  percent: number;
  stageLabel: string;
  detail?: string;
  etaSeconds?: number;
}

export interface EnhancedVideoResult {
  blob: Blob;
  previewUrl: string;
  outputFileName: string;
  originalSize: number;
  outputSize: number;
  sourceDurationSec?: number;
  outputDurationSec?: number;
  appliedFilterChain: string;
  audioNote: string;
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

function buildScaleFilter(target: VideoUpscaleTarget): string {
  switch (target) {
    case '1080p':
      return 'scale=-2:1080:flags=lanczos';
    case '2k':
      return 'scale=-2:1440:flags=lanczos';
    case '4k':
      return 'scale=-2:2160:flags=lanczos';
    case 'original':
      return 'scale=trunc(iw/2)*2:trunc(ih/2)*2:flags=lanczos';
  }
}

function buildSlowMoAudioFilter(speed: SlowMoSpeed): string {
  if (speed === 0.75) {
    return 'atempo=0.75,aresample=async=1:first_pts=0';
  }
  if (speed === 0.5) {
    return 'atempo=0.5,aresample=async=1:first_pts=0';
  }
  // 0.25x requires chaining two 0.5 atempo stages (valid range is 0.5..2.0 per stage)
  return 'atempo=0.5,atempo=0.5,aresample=async=1:first_pts=0';
}

export async function enhanceVideoWithSlowMo(
  file: File,
  options: VideoQualityOptions,
  onProgress: (p: VideoEnhanceProgress) => void
): Promise<EnhancedVideoResult> {
  const startMs = performance.now();

  const ffmpeg = await getLoadedFFmpeg((p) =>
    onProgress({
      percent: Math.min(8, p.percent),
      stageLabel: p.stageLabel,
      detail: p.detail,
    })
  );

  const inputExt = getExtension(file.name) || 'mp4';
  const inputVirtualName = `enh_in_${Date.now()}.${inputExt}`;
  const outputVirtualName = `enh_out_${Date.now()}.mp4`;

  onProgress({
    percent: 10,
    stageLabel: 'جاري تحميل الفيديو إلى ذاكرة المعالج المحلية...',
  });

  await ffmpeg.writeFile(inputVirtualName, await fetchFile(file));

  let sourceDurationSec = 0;
  let hasAudioStream = false;
  let lastLoggedError = '';

  const expectedSpeedMultiplier = options.slowMoEnabled
    ? 1 / options.slowMoSpeed
    : 1;

  const updateProgressWithEta = (
    pct: number,
    stageLabel: string,
    detail?: string
  ) => {
    const clamped = Math.min(98, Math.max(10, Math.round(pct)));
    let etaSeconds: number | undefined;
    if (clamped > 14) {
      const elapsed = (performance.now() - startMs) / 1000;
      const effectiveProgress = (clamped - 10) / 88;
      if (effectiveProgress > 0.03 && elapsed > 0.5) {
        etaSeconds = Math.max(
          1,
          Math.round((elapsed * (1 - effectiveProgress)) / effectiveProgress)
        );
      }
    }
    onProgress({percent: clamped, stageLabel, detail, etaSeconds});
  };

  const logHandler = ({message}: {message: string}) => {
    if (message.includes('Duration:')) {
      const dMatch = message.match(/Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/);
      if (dMatch) {
        sourceDurationSec = parseTimeToSeconds(dMatch[1]);
      }
    }
    if (message.includes('Stream #') && message.includes('Audio:')) {
      hasAudioStream = true;
    }
    if (message.includes('time=') && sourceDurationSec > 0) {
      const tMatch = message.match(/time=(\d+:\d+:\d+(?:\.\d+)?)/);
      if (tMatch) {
        const curOutSec = parseTimeToSeconds(tMatch[1]);
        const expectedOutDuration = sourceDurationSec * expectedSpeedMultiplier;
        const ratio = Math.min(1, curOutSec / Math.max(0.1, expectedOutDuration));
        const pct = 14 + ratio * 83;
        updateProgressWithEta(
          pct,
          options.slowMoEnabled
            ? `جاري توليد الإطارات البينية وتحسين النقاء (${options.slowMoSpeed}x Slow-Mo)...`
            : 'جاري تطبيق فلاتر النقاء ورفع الدقة (Lanczos + CRF 18)...',
          `${curOutSec.toFixed(1)}s / ${expectedOutDuration.toFixed(1)}s`
        );
      }
    }
    if (
      message.toLowerCase().includes('error') ||
      message.toLowerCase().includes('invalid')
    ) {
      lastLoggedError = message;
    }
  };

  const progressHandler = ({progress}: {progress: number}) => {
    if (Number.isFinite(progress) && progress > 0 && progress <= 1) {
      updateProgressWithEta(
        14 + progress * 83,
        options.slowMoEnabled
          ? `جاري معالجة الحركة البطيئة (${options.slowMoSpeed}x)...`
          : 'جاري تحسين جودة الفيديو محلياً...'
      );
    }
  };

  ffmpeg.on('log', logHandler);
  ffmpeg.on('progress', progressHandler);

  try {
    // Construct real FFmpeg -vf pipeline
    const vfParts: string[] = [];

    // 1) Noise reduction first (improves motion estimation accuracy)
    if (options.enableDenoise) {
      vfParts.push('hqdn3d=1.5:1.5:6:6');
    }

    // 2) Smooth Slow-Motion (setpts + minterpolate)
    if (options.slowMoEnabled) {
      const ptsFactor = (1 / options.slowMoSpeed).toFixed(4);
      vfParts.push(`setpts=${ptsFactor}*PTS`);
      if (options.interpolationMode === 'mci') {
        vfParts.push(
          `minterpolate=fps=${options.slowMoFps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`
        );
      } else {
        vfParts.push(`minterpolate=fps=${options.slowMoFps}:mi_mode=blend`);
      }
    }

    // 3) Lanczos upscaling / dimension normalization
    vfParts.push(buildScaleFilter(options.upscaleTarget));

    // 4) Edge & detail sharpening
    if (options.enableSharpen) {
      vfParts.push('unsharp=5:5:1.0:5:5:0.0');
    }

    const filterChain = vfParts.join(',');
    const baseVideoArgs = [
      '-fflags',
      '+genpts',
      '-i',
      inputVirtualName,
      '-vf',
      filterChain,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
    ];

    let audioNote = '';
    let exitCode = 1;

    if (options.slowMoEnabled) {
      if (options.slowMoAudioMode === 'mute') {
        exitCode = await ffmpeg.exec([
          ...baseVideoArgs,
          '-an',
          '-y',
          outputVirtualName,
        ]);
        audioNote = 'تم كتم الصوت حسب اختيارك لتجربة سلوموشن بصرية صافية.';
      } else {
        const atempoFilter = buildSlowMoAudioFilter(options.slowMoSpeed);
        exitCode = await ffmpeg.exec([
          ...baseVideoArgs,
          '-af',
          atempoFilter,
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-y',
          outputVirtualName,
        ]);

        if (exitCode !== 0 && !hasAudioStream) {
          // Input clip has no audio stream -> retry cleanly with -an
          exitCode = await ffmpeg.exec([
            ...baseVideoArgs,
            '-an',
            '-y',
            outputVirtualName,
          ]);
          audioNote = 'الفيديو الأصلي لا يحتوي على مسار صوتي؛ تم التصدير بدون صوت.';
        } else if (exitCode === 0) {
          audioNote = `تم إبطاء الصوت بتناغم طبيعي متطابق (${options.slowMoSpeed}x atempo) بدون تشوه.`;
        }
      }
    } else {
      // Normal speed video clarity/upscale -> try copying original audio first
      exitCode = await ffmpeg.exec([
        ...baseVideoArgs,
        '-c:a',
        'copy',
        '-avoid_negative_ts',
        'make_zero',
        '-y',
        outputVirtualName,
      ]);
      if (exitCode === 0) {
        audioNote = hasAudioStream
          ? 'تم الحفاظ على مسار الصوت الأصلي (-c:a copy) بدون إعادة ضغط.'
          : 'تمت معالجة الفيديو بنجاح.';
      } else {
        exitCode = await ffmpeg.exec([
          ...baseVideoArgs,
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-af',
          'aresample=async=1:first_pts=0',
          '-y',
          outputVirtualName,
        ]);
        if (exitCode !== 0 && !hasAudioStream) {
          exitCode = await ffmpeg.exec([
            ...baseVideoArgs,
            '-an',
            '-y',
            outputVirtualName,
          ]);
        }
        audioNote = 'تمت مزامنة الصوت بجودة AAC 192kbps.';
      }
    }

    if (exitCode !== 0) {
      throw new Error(
        lastLoggedError ||
          `تعذر إتمام معالجة الفيديو عبر FFmpeg (رمز الحالة ${exitCode}).`
      );
    }

    onProgress({
      percent: 99,
      stageLabel: 'جاري تجهيز ملف الفيديو النهائي للمعاينة...',
    });

    const rawData = await ffmpeg.readFile(outputVirtualName);
    const uint8 =
      rawData instanceof Uint8Array
        ? new Uint8Array(rawData)
        : new TextEncoder().encode(rawData as string);
    const blob = new Blob([uint8], {type: 'video/mp4'});
    const previewUrl = URL.createObjectURL(blob);

    const suffixParts = [
      options.upscaleTarget === 'original' ? 'enhanced' : options.upscaleTarget,
    ];
    if (options.slowMoEnabled) {
      suffixParts.push(`slowmo_${options.slowMoSpeed}x_${options.slowMoFps}fps`);
    }

    onProgress({
      percent: 100,
      stageLabel: 'اكتمل تحسين الفيديو بنجاح',
    });

    return {
      blob,
      previewUrl,
      outputFileName: `${stripExtension(file.name)}_${suffixParts.join('_')}.mp4`,
      originalSize: file.size,
      outputSize: blob.size,
      sourceDurationSec: sourceDurationSec || undefined,
      outputDurationSec: sourceDurationSec
        ? sourceDurationSec * expectedSpeedMultiplier
        : undefined,
      appliedFilterChain: filterChain,
      audioNote,
    };
  } finally {
    ffmpeg.off('log', logHandler);
    ffmpeg.off('progress', progressHandler);
    try {
      await ffmpeg.deleteFile(inputVirtualName);
    } catch {
      // ignore
    }
    try {
      await ffmpeg.deleteFile(outputVirtualName);
    } catch {
      // ignore
    }
  }
}
