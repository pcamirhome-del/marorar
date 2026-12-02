import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  FileVideo,
  Gauge,
  Image as ImageIcon,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  type EnhanceOptions,
  type EnhanceProgress,
  type EnhancedImageResult,
  type ImageQualityPreset,
  enhanceImageTo300DpiPng,
  exportEnhancedPngToPdf,
} from '@/src/services/dpiEnhancer';
import {
  type EnhancedVideoResult,
  type SlowMoAudioMode,
  type SlowMoFps,
  type SlowMoInterpolationMode,
  type SlowMoSpeed,
  type VideoEnhanceProgress,
  type VideoQualityOptions,
  type VideoUpscaleTarget,
  enhanceVideoWithSlowMo,
} from '@/src/services/videoQualityEngine';
import {
  isImageFile,
  isVideoFile,
  saveBlobToDevice,
} from '@/src/utils/fileSystem';
import {formatBytes} from '@/src/utils/format';
import {handleRevealPointerMove} from '@/src/utils/reveal';

function formatEta(seconds?: number): string {
  if (!seconds || seconds <= 0) return '';
  if (seconds < 60) return `متبقي ~${seconds} ث`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `متبقي ~${mins} د ${secs} ث`;
}

export const DpiEnhancerTab: React.FC = () => {
  const inputRef = useRef<HTMLInputElement>(null);

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<'image' | 'video'>('image');

  // Image Super-Resolution Options
  const [imageOptions, setImageOptions] = useState<EnhanceOptions>({
    qualityPreset: 'ultra_2k',
    denoisePercent: 30,
    sharpnessPercent: 45,
    microContrastPercent: 25,
  });

  // Video Upscale & Slow-Motion Studio Options
  const [videoOptions, setVideoOptions] = useState<VideoQualityOptions>({
    upscaleTarget: '1080p',
    enableDenoise: true,
    enableSharpen: true,
    slowMoEnabled: false,
    slowMoSpeed: 0.5,
    slowMoFps: 60,
    interpolationMode: 'mci',
    slowMoAudioMode: 'atempo',
  });

  const [isProcessing, setIsProcessing] = useState(false);
  const [imageProgress, setImageProgress] = useState<EnhanceProgress | null>(
    null
  );
  const [videoProgress, setVideoProgress] =
    useState<VideoEnhanceProgress | null>(null);

  const [enhancedImage, setEnhancedImage] =
    useState<EnhancedImageResult | null>(null);
  const [enhancedVideo, setEnhancedVideo] =
    useState<EnhancedVideoResult | null>(null);

  const [previewTab, setPreviewTab] = useState<'enhanced' | 'original'>(
    'enhanced'
  );
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    };
  }, [sourceUrl]);

  useEffect(() => {
    return () => {
      if (enhancedImage?.previewUrl) {
        URL.revokeObjectURL(enhancedImage.previewUrl);
      }
    };
  }, [enhancedImage]);

  useEffect(() => {
    return () => {
      if (enhancedVideo?.previewUrl) {
        URL.revokeObjectURL(enhancedVideo.previewUrl);
      }
    };
  }, [enhancedVideo]);

  const loadFile = (file: File) => {
    const isVid = isVideoFile(file);
    const isImg = isImageFile(file);
    if (!isImg && !isVid) {
      setStatusNotice({
        type: 'error',
        text: 'صيغة غير مدعومة. يرجى اختيار صورة (JPG, PNG, WEBP) أو فيديو (MP4, MOV, WEBM).',
      });
      return;
    }

    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    if (enhancedImage?.previewUrl) URL.revokeObjectURL(enhancedImage.previewUrl);
    if (enhancedVideo?.previewUrl) URL.revokeObjectURL(enhancedVideo.previewUrl);

    setSourceFile(file);
    setSourceUrl(URL.createObjectURL(file));
    setMediaKind(isVid ? 'video' : 'image');
    setEnhancedImage(null);
    setEnhancedVideo(null);
    setZoomLevel(1);
    setStatusNotice(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) loadFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (isProcessing) return;
    const file = e.dataTransfer.files?.[0];
    if (file) loadFile(file);
  };

  const handleProcessMedia = async () => {
    if (!sourceFile) return;
    setIsProcessing(true);
    setStatusNotice(null);

    try {
      if (mediaKind === 'image') {
        setImageProgress({percent: 2, stageLabel: 'جاري تهيئة محرك الصور...'});
        const res = await enhanceImageTo300DpiPng(
          sourceFile,
          imageOptions,
          (prog) => setImageProgress(prog)
        );
        setEnhancedImage(res);
        setPreviewTab('enhanced');
      } else {
        setVideoProgress({
          percent: 2,
          stageLabel: 'جاري تهيئة محرك FFmpeg المحلي...',
        });
        const res = await enhanceVideoWithSlowMo(
          sourceFile,
          videoOptions,
          (prog) => setVideoProgress(prog)
        );
        setEnhancedVideo(res);
        setPreviewTab('enhanced');
      }
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء معالجة الملف محلياً.',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportImagePng = async () => {
    if (!enhancedImage) return;
    const res = await saveBlobToDevice(
      enhancedImage.pngBlob,
      enhancedImage.outputFileName,
      'image/png'
    );
    setStatusNotice({type: 'success', text: res.message});
  };

  const handleExportImagePdf = async () => {
    if (!enhancedImage) return;
    setIsExportingPdf(true);
    try {
      const {pdfBlob, outputFileName} =
        await exportEnhancedPngToPdf(enhancedImage);
      const res = await saveBlobToDevice(
        pdfBlob,
        outputFileName,
        'application/pdf'
      );
      setStatusNotice({type: 'success', text: res.message});
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'فشل توليد ملف PDF عالي الدقة.',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportVideo = async () => {
    if (!enhancedVideo) return;
    const res = await saveBlobToDevice(
      enhancedVideo.blob,
      enhancedVideo.outputFileName,
      'video/mp4'
    );
    setStatusNotice({type: 'success', text: res.message});
  };

  const activeProgress =
    mediaKind === 'image' ? imageProgress : videoProgress;

  return (
    <div className="space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Top Studio Header & File Dropzone */}
      <section
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        className="fluent-acrylic rounded-2xl p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-white">
              استوديو تحسين الجودة والحركة البطيئة
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              رفع دقة الصور بتقنية{' '}
              <span className="font-tech text-sky-300">Lanczos3 + 300 DPI</span>{' '}
              أو تحسين نقاء الفيديو وصناعة حركة بطيئة سلسة محلياً 100%.
            </p>
          </div>

          <button
            type="button"
            disabled={isProcessing}
            onClick={() => inputRef.current?.click()}
            onPointerMove={handleRevealPointerMove}
            className="fluent-reveal inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-sky-400/55 bg-sky-500/20 px-4 text-xs sm:text-sm font-bold text-white shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Upload className="h-4 w-4 text-sky-300" />
            <span>
              {sourceFile ? 'تغيير الصورة / الفيديو' : 'اختيار صورة أو فيديو'}
            </span>
          </button>
        </div>

        {/* Dropzone Status Box */}
        <div
          onClick={() => !isProcessing && inputRef.current?.click()}
          className="rounded-2xl border border-dashed border-sky-400/35 bg-slate-950/45 p-4 sm:p-5 text-center cursor-pointer hover:border-sky-400/60 transition"
        >
          {sourceFile ? (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-white break-all">
                {mediaKind === 'video' ? (
                  <FileVideo className="h-5 w-5 text-sky-300 shrink-0" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-sky-300 shrink-0" />
                )}
                <span>{sourceFile.name}</span>
              </span>
              <span className="font-tech text-xs text-sky-300">
                {mediaKind === 'video' ? 'فيديو' : 'صورة'} ·{' '}
                {formatBytes(sourceFile.size)}
              </span>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="text-xs sm:text-sm font-semibold text-slate-100">
                اسحب أي صورة أو فيديو هنا للبدء — تتكيف الأدوات تلقائياً مع نوع الملف
              </div>
              <div className="font-tech text-[11px] text-slate-400">
                Images: JPG · PNG · WEBP | Videos: MP4 · MOV · WEBM
              </div>
            </div>
          )}
        </div>

        {/* IMAGE MODE CONTROLS */}
        {mediaKind === 'image' && (
          <div className="space-y-4">
            <div className="text-xs sm:text-sm font-bold text-white">
              مستوى الدقة والتحسين للصور (Super-Resolution & 300 DPI)
            </div>

            {/* 3 Quality Preset Buttons (max 4 in 1 row) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    id: 'standard',
                    title: 'جودة قياسية محسّنة',
                    sub: '1x + تنقية وإزالة ضوضاء',
                  },
                  {
                    id: 'ultra_2k',
                    title: 'جودة فائقة (2K / 2x)',
                    sub: 'Lanczos3 2x + 300 DPI',
                  },
                  {
                    id: 'print_4k',
                    title: 'جودة طباعة قصوى (4K / 4x)',
                    sub: 'Lanczos3 4x + 300 DPI',
                  },
                ] as Array<{
                  id: ImageQualityPreset;
                  title: string;
                  sub: string;
                }>
              ).map((preset) => {
                const active = imageOptions.qualityPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isProcessing}
                    onClick={() =>
                      setImageOptions((o) => ({...o, qualityPreset: preset.id}))
                    }
                    onPointerMove={handleRevealPointerMove}
                    className={`fluent-reveal min-h-[60px] rounded-xl border p-3 text-right cursor-pointer ${
                      active
                        ? 'border-sky-400 bg-sky-500/25 text-white shadow-[0_0_16px_rgba(0,168,255,0.35)]'
                        : 'border-sky-400/25 bg-slate-950/50 text-slate-300'
                    }`}
                  >
                    <div className="text-xs sm:text-sm font-bold leading-tight">
                      {preset.title}
                    </div>
                    <div className="font-tech text-[11px] text-sky-200/80 mt-1">
                      {preset.sub}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 3 Pixel-level Enhancement Sliders */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-1">
                  <span>إزالة الضوضاء (Bilateral)</span>
                  <span className="font-tech text-sky-300">
                    {imageOptions.denoisePercent}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={isProcessing}
                  value={imageOptions.denoisePercent}
                  onChange={(e) =>
                    setImageOptions((o) => ({
                      ...o,
                      denoisePercent: Number(e.target.value),
                    }))
                  }
                  className="fluent-slider w-full"
                />
              </div>

              <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-1">
                  <span>استعادة التفاصيل (Unsharp)</span>
                  <span className="font-tech text-sky-300">
                    {imageOptions.sharpnessPercent}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={isProcessing}
                  value={imageOptions.sharpnessPercent}
                  onChange={(e) =>
                    setImageOptions((o) => ({
                      ...o,
                      sharpnessPercent: Number(e.target.value),
                    }))
                  }
                  className="fluent-slider w-full"
                />
              </div>

              <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-1">
                  <span>التباين الدقيق (Micro-Contrast)</span>
                  <span className="font-tech text-sky-300">
                    {imageOptions.microContrastPercent}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={isProcessing}
                  value={imageOptions.microContrastPercent}
                  onChange={(e) =>
                    setImageOptions((o) => ({
                      ...o,
                      microContrastPercent: Number(e.target.value),
                    }))
                  }
                  className="fluent-slider w-full"
                />
              </div>
            </div>
          </div>
        )}

        {/* VIDEO MODE CONTROLS */}
        {mediaKind === 'video' && (
          <div className="space-y-4">
            <div className="text-xs sm:text-sm font-bold text-white">
              إعدادات رفع نقاء الفيديو (Lanczos Upscaling & Clarity)
            </div>

            {/* 4 Resolution Buttons in 1 row (max 4 rule) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  {id: 'original', label: 'الدقة الأصلية (نقاء فقط)'},
                  {id: '1080p', label: '1080p Full HD'},
                  {id: '2k', label: '2K QHD (1440p)'},
                  {id: '4k', label: '4K UHD (2160p)'},
                ] as Array<{id: VideoUpscaleTarget; label: string}>
              ).map((item) => {
                const active = videoOptions.upscaleTarget === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isProcessing}
                    onClick={() =>
                      setVideoOptions((o) => ({...o, upscaleTarget: item.id}))
                    }
                    onPointerMove={handleRevealPointerMove}
                    className={`fluent-reveal min-h-[46px] rounded-xl border px-2 py-2 text-[11px] sm:text-xs font-bold leading-tight break-words cursor-pointer ${
                      active
                        ? 'border-sky-400 bg-sky-500/30 text-white shadow-[0_0_16px_rgba(0,168,255,0.35)]'
                        : 'border-sky-400/25 bg-slate-950/50 text-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Denoise + Sharpen Clarity Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() =>
                  setVideoOptions((o) => ({...o, enableDenoise: !o.enableDenoise}))
                }
                onPointerMove={handleRevealPointerMove}
                className={`fluent-reveal flex min-h-[46px] items-center justify-between rounded-xl border px-3.5 text-xs sm:text-sm font-semibold cursor-pointer ${
                  videoOptions.enableDenoise
                    ? 'border-sky-400/55 bg-sky-500/20 text-white'
                    : 'border-sky-400/20 bg-slate-950/50 text-slate-400'
                }`}
              >
                <span>تنظيف التشويش البصري (hqdn3d)</span>
                <span className="font-tech text-xs text-sky-300">
                  {videoOptions.enableDenoise ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                disabled={isProcessing}
                onClick={() =>
                  setVideoOptions((o) => ({...o, enableSharpen: !o.enableSharpen}))
                }
                onPointerMove={handleRevealPointerMove}
                className={`fluent-reveal flex min-h-[46px] items-center justify-between rounded-xl border px-3.5 text-xs sm:text-sm font-semibold cursor-pointer ${
                  videoOptions.enableSharpen
                    ? 'border-sky-400/55 bg-sky-500/20 text-white'
                    : 'border-sky-400/20 bg-slate-950/50 text-slate-400'
                }`}
              >
                <span>زيادة حدة التفاصيل (unsharp 5×5)</span>
                <span className="font-tech text-xs text-sky-300">
                  {videoOptions.enableSharpen ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>

            {/* Slow-Motion Studio Section */}
            <div className="rounded-2xl border border-sky-400/30 bg-slate-950/55 p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Gauge className="h-4 w-4 text-sky-300" />
                    <span>استوديو الحركة البطيئة (Smooth Slow-Motion)</span>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    توليد إطارات بينية حقيقية لمنع التقطيع وضبط تزامن الصوت
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() =>
                    setVideoOptions((o) => ({
                      ...o,
                      slowMoEnabled: !o.slowMoEnabled,
                    }))
                  }
                  onPointerMove={handleRevealPointerMove}
                  className={`fluent-reveal min-h-[44px] rounded-xl border px-4 text-xs sm:text-sm font-bold cursor-pointer shrink-0 ${
                    videoOptions.slowMoEnabled
                      ? 'border-cyan-300 bg-sky-500/35 text-white shadow-[0_0_16px_rgba(0,168,255,0.4)]'
                      : 'border-sky-400/30 bg-slate-900/70 text-slate-300'
                  }`}
                >
                  {videoOptions.slowMoEnabled
                    ? 'الحركة البطيئة مفعّلة'
                    : 'تفعيل الحركة البطيئة'}
                </button>
              </div>

              {videoOptions.slowMoEnabled && (
                <div className="space-y-3.5 pt-1">
                  {/* 3 Slow-Mo Speed Buttons */}
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        {
                          speed: 0.75,
                          title: '0.75x',
                          sub: 'إبطاء سينمائي ناعم',
                        },
                        {
                          speed: 0.5,
                          title: '0.50x',
                          sub: 'إبطاء متوسط (نصف السرعة)',
                        },
                        {
                          speed: 0.25,
                          title: '0.25x',
                          sub: 'إبطاء فائق (ربع السرعة)',
                        },
                      ] as Array<{
                        speed: SlowMoSpeed;
                        title: string;
                        sub: string;
                      }>
                    ).map((s) => {
                      const active = videoOptions.slowMoSpeed === s.speed;
                      return (
                        <button
                          key={s.speed}
                          type="button"
                          disabled={isProcessing}
                          onClick={() =>
                            setVideoOptions((o) => ({...o, slowMoSpeed: s.speed}))
                          }
                          onPointerMove={handleRevealPointerMove}
                          className={`fluent-reveal min-h-[56px] rounded-xl border p-2 text-center cursor-pointer ${
                            active
                              ? 'border-sky-400 bg-sky-500/30 text-white'
                              : 'border-sky-400/25 bg-slate-900/60 text-slate-300'
                          }`}
                        >
                          <div className="font-tech text-xs sm:text-sm font-bold text-sky-200">
                            {s.title}
                          </div>
                          <div className="text-[10px] sm:text-[11px] leading-tight break-words mt-0.5">
                            {s.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Max 2 Selects side-by-side */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="interp-mode-select"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        تقنية نعومة الإطارات (Frame Interpolation)
                      </label>
                      <select
                        id="interp-mode-select"
                        disabled={isProcessing}
                        value={videoOptions.interpolationMode}
                        onChange={(e) =>
                          setVideoOptions((o) => ({
                            ...o,
                            interpolationMode: e.target
                              .value as SlowMoInterpolationMode,
                          }))
                        }
                        className="min-h-[44px] w-full rounded-xl border border-sky-400/30 bg-slate-950/80 px-3 text-sm text-white focus:border-sky-400 focus:outline-none"
                      >
                        <option value="mci">
                          توليد إطارات ذكي MCI / AOBMC (أعلى نعومة)
                        </option>
                        <option value="blend">
                          دمج إطارات سريع Blend (أخف على الأجهزة الضعيفة)
                        </option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="slowmo-fps-select"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        معدل الإطارات الناتج (Output FPS)
                      </label>
                      <select
                        id="slowmo-fps-select"
                        disabled={isProcessing}
                        value={videoOptions.slowMoFps}
                        onChange={(e) =>
                          setVideoOptions((o) => ({
                            ...o,
                            slowMoFps: Number(e.target.value) as SlowMoFps,
                          }))
                        }
                        className="min-h-[44px] w-full rounded-xl border border-sky-400/30 bg-slate-950/80 px-3 text-sm text-white focus:border-sky-400 focus:outline-none"
                      >
                        <option value={60}>60 FPS (حركة حريرية)</option>
                        <option value={30}>30 FPS (توازن وسرعة)</option>
                      </select>
                    </div>
                  </div>

                  {/* Audio Handling with Slow-Motion */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() =>
                        setVideoOptions((o) => ({
                          ...o,
                          slowMoAudioMode: 'atempo' as SlowMoAudioMode,
                        }))
                      }
                      className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl border px-3 text-xs sm:text-sm font-semibold cursor-pointer ${
                        videoOptions.slowMoAudioMode === 'atempo'
                          ? 'border-sky-400 bg-sky-500/25 text-white'
                          : 'border-sky-400/20 bg-slate-900/60 text-slate-300'
                      }`}
                    >
                      <Volume2 className="h-4 w-4 text-sky-300 shrink-0" />
                      <span>إبطاء الصوت بتناغم طبيعي (atempo)</span>
                    </button>

                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() =>
                        setVideoOptions((o) => ({
                          ...o,
                          slowMoAudioMode: 'mute' as SlowMoAudioMode,
                        }))
                      }
                      className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl border px-3 text-xs sm:text-sm font-semibold cursor-pointer ${
                        videoOptions.slowMoAudioMode === 'mute'
                          ? 'border-sky-400 bg-sky-500/25 text-white'
                          : 'border-sky-400/20 bg-slate-900/60 text-slate-300'
                      }`}
                    >
                      <VolumeX className="h-4 w-4 text-sky-300 shrink-0" />
                      <span>كتم الصوت</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Primary Process CTA */}
        <button
          type="button"
          disabled={!sourceFile || isProcessing}
          onClick={handleProcessMedia}
          onPointerMove={handleRevealPointerMove}
          className="fluent-reveal flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-xl border border-sky-300/60 bg-gradient-to-r from-sky-500/80 to-blue-600/80 px-5 text-sm sm:text-base font-bold text-white shadow-lg cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Wand2 className="h-5 w-5 text-sky-100" />
          <span>
            {isProcessing
              ? 'جاري المعالجة محلياً...'
              : mediaKind === 'video'
              ? videoOptions.slowMoEnabled
                ? `تحسين الفيديو وتطبيق السلوموشن (${videoOptions.slowMoSpeed}x)`
                : 'بدء تحسين نقاء ورفع دقة الفيديو'
              : 'بدء رفع الجودة وتجهيز 300 DPI'}
          </span>
        </button>

        {/* Real Progress + ETA Bar */}
        {isProcessing && activeProgress && (
          <div className="rounded-xl border border-sky-400/35 bg-slate-950/70 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <span className="font-semibold text-sky-100">
                {activeProgress.stageLabel}
              </span>
              <div className="flex items-center gap-2.5 font-tech text-sky-300 shrink-0">
                {activeProgress.etaSeconds !== undefined && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-300">
                    <Clock className="h-3.5 w-3.5 text-sky-300" />
                    {formatEta(activeProgress.etaSeconds)}
                  </span>
                )}
                <span className="font-bold">{activeProgress.percent}%</span>
              </div>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-[width] duration-150"
                style={{width: `${activeProgress.percent}%`}}
              />
            </div>
            {mediaKind === 'video' && videoProgress?.detail && (
              <div className="font-tech text-[11px] text-slate-400">
                {videoProgress.detail}
              </div>
            )}
          </div>
        )}

        {statusNotice && (
          <div
            role="alert"
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
              statusNotice.type === 'error'
                ? 'border-rose-400/40 bg-rose-950/45 text-rose-100'
                : statusNotice.type === 'success'
                ? 'border-emerald-400/40 bg-emerald-950/40 text-emerald-100'
                : 'border-sky-400/30 bg-sky-950/40 text-sky-100'
            }`}
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{statusNotice.text}</span>
          </div>
        )}
      </section>

      {/* IMAGE RESULT & EXPORT */}
      {mediaKind === 'image' && enhancedImage && (
        <section className="fluent-acrylic rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-white">
              <CheckCircle2 className="h-5 w-5 text-emerald-300" />
              <span>تم تحسين الصورة والتحقق الثنائي من 300 DPI</span>
            </div>
            <span className="font-tech text-xs text-sky-300">
              {formatBytes(enhancedImage.metadata.fileSize)}
            </span>
          </div>

          <div
            dir="ltr"
            className="rounded-xl border border-sky-400/30 bg-slate-950/75 p-3.5 font-tech text-xs sm:text-sm text-sky-100 flex flex-wrap items-center gap-x-3 gap-y-1.5"
          >
            <span>Format: {enhancedImage.metadata.format}</span>
            <span className="text-sky-500" aria-hidden="true">
              |
            </span>
            <span>Bit Depth: {enhancedImage.metadata.bitDepthLabel}</span>
            <span className="text-sky-500" aria-hidden="true">
              |
            </span>
            <span className="text-emerald-300 font-bold">
              DPI: {enhancedImage.metadata.dpiX} x {enhancedImage.metadata.dpiY}
            </span>
            <span className="text-sky-500" aria-hidden="true">
              |
            </span>
            <span>
              {enhancedImage.metadata.originalWidth}×
              {enhancedImage.metadata.originalHeight} →{' '}
              {enhancedImage.metadata.width}×{enhancedImage.metadata.height} px (
              {enhancedImage.metadata.scaleApplied}x)
            </span>
            <span className="text-sky-500" aria-hidden="true">
              |
            </span>
            <span className="text-sky-300">
              pHYs: {enhancedImage.metadata.pixelsPerMeterX} px/m
            </span>
          </div>

          {sourceUrl && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-sky-400/25 bg-slate-950/60 p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('enhanced')}
                    className={`min-h-[40px] rounded-lg px-3.5 text-xs sm:text-sm font-semibold cursor-pointer ${
                      previewTab === 'enhanced'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    النسخة المحسنة (300 DPI)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTab('original')}
                    className={`min-h-[40px] rounded-lg px-3.5 text-xs sm:text-sm font-semibold cursor-pointer ${
                      previewTab === 'original'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    الأصلية
                  </button>
                </div>

                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.max(1, z - 0.5))}
                    disabled={zoomLevel <= 1}
                    aria-label="تصغير"
                    className="fluent-reveal flex h-10 w-10 items-center justify-center rounded-lg border border-sky-400/25 bg-slate-950/60 text-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <span className="font-tech text-xs text-sky-200 min-w-[42px] text-center">
                    {zoomLevel.toFixed(1)}x
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.min(4, z + 0.5))}
                    disabled={zoomLevel >= 4}
                    aria-label="تكبير"
                    className="fluent-reveal flex h-10 w-10 items-center justify-center rounded-lg border border-sky-400/25 bg-slate-950/60 text-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-sky-400/25 bg-slate-950/85 p-2 flex items-center justify-center h-[350px] overflow-auto">
                <img
                  src={
                    previewTab === 'enhanced'
                      ? enhancedImage.previewUrl
                      : sourceUrl
                  }
                  alt={
                    previewTab === 'enhanced'
                      ? 'الصورة المحسنة بدقة 300 DPI'
                      : 'الصورة الأصلية'
                  }
                  style={{
                    transform: `scale(${zoomLevel})`,
                    transformOrigin: 'center center',
                  }}
                  className="max-h-[330px] w-auto object-contain rounded-lg transition-transform duration-150"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={handleExportImagePng}
              onPointerMove={handleRevealPointerMove}
              className="fluent-reveal flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-sky-400/60 bg-sky-500/25 px-4 text-xs sm:text-sm font-bold text-white cursor-pointer"
            >
              <Download className="h-4 w-4 text-sky-300 shrink-0" />
              <span>تصدير وحفظ على الجهاز (PNG 300 DPI)</span>
            </button>

            <button
              type="button"
              disabled={isExportingPdf}
              onClick={handleExportImagePdf}
              onPointerMove={handleRevealPointerMove}
              className="fluent-reveal flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-cyan-400/55 bg-blue-600/35 px-4 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
            >
              <FileText className="h-4 w-4 text-cyan-200 shrink-0" />
              <span>
                {isExportingPdf
                  ? 'جاري تجهيز ملف PDF...'
                  : 'تصدير PDF بنفس الجودة الكاملة'}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* VIDEO RESULT & PREVIEW */}
      {mediaKind === 'video' && enhancedVideo && (
        <section className="fluent-acrylic rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-white">
              <CheckCircle2 className="h-5 w-5 text-emerald-300" />
              <span>اكتمل تحسين الفيديو — جاهز للمعاينة والحفظ</span>
            </div>
            <span className="font-tech text-xs text-sky-300">
              {formatBytes(enhancedVideo.outputSize)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3">
              <div className="text-xs text-slate-400">الحجم الأصلي</div>
              <div className="font-tech text-sm font-bold text-slate-100 mt-1">
                {formatBytes(enhancedVideo.originalSize)}
              </div>
            </div>
            <div className="rounded-xl border border-sky-400/30 bg-sky-950/40 p-3">
              <div className="text-xs text-sky-300">الحجم الناتج</div>
              <div className="font-tech text-sm font-bold text-sky-200 mt-1">
                {formatBytes(enhancedVideo.outputSize)}
              </div>
            </div>
            <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3">
              <div className="text-xs text-slate-400">المدة الأصلية</div>
              <div className="font-tech text-sm font-bold text-slate-100 mt-1">
                {enhancedVideo.sourceDurationSec
                  ? `${enhancedVideo.sourceDurationSec.toFixed(1)}s`
                  : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3">
              <div className="text-xs text-slate-400">المدة بعد المعالجة</div>
              <div className="font-tech text-sm font-bold text-emerald-300 mt-1">
                {enhancedVideo.outputDurationSec
                  ? `${enhancedVideo.outputDurationSec.toFixed(1)}s`
                  : '—'}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100 space-y-1">
            <div>{enhancedVideo.audioNote}</div>
            <div dir="ltr" className="font-tech text-[11px] text-sky-300/90 break-all">
              -vf {enhancedVideo.appliedFilterChain}
            </div>
          </div>

          {sourceUrl && (
            <div className="space-y-2.5">
              <div className="inline-flex rounded-xl border border-sky-400/25 bg-slate-950/60 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewTab('enhanced')}
                  className={`min-h-[40px] rounded-lg px-3.5 text-xs sm:text-sm font-semibold cursor-pointer ${
                    previewTab === 'enhanced'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  الفيديو المحسّن
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('original')}
                  className={`min-h-[40px] rounded-lg px-3.5 text-xs sm:text-sm font-semibold cursor-pointer ${
                    previewTab === 'original'
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  الأصلي
                </button>
              </div>

              <div className="rounded-2xl border border-sky-400/25 bg-black overflow-hidden flex items-center justify-center max-h-[420px]">
                <video
                  key={previewTab}
                  src={
                    previewTab === 'enhanced'
                      ? enhancedVideo.previewUrl
                      : sourceUrl
                  }
                  controls
                  playsInline
                  className="w-full max-h-[410px] object-contain"
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportVideo}
            onPointerMove={handleRevealPointerMove}
            className="fluent-reveal flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-sky-400/60 bg-sky-500/25 px-4 text-xs sm:text-sm font-bold text-white cursor-pointer"
          >
            <Download className="h-4 w-4 text-sky-300 shrink-0" />
            <span>تصدير وحفظ على الجهاز (MP4)</span>
          </button>
        </section>
      )}

      {/* Initial Source Preview before processing */}
      {sourceUrl && !enhancedImage && !enhancedVideo && !isProcessing && (
        <section className="fluent-acrylic rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between text-xs sm:text-sm">
            <span className="font-semibold text-white truncate">
              معاينة الملف الأصلي: {sourceFile?.name}
            </span>
            <span className="font-tech text-sky-300 shrink-0">
              {sourceFile ? formatBytes(sourceFile.size) : ''}
            </span>
          </div>
          <div className="rounded-xl border border-sky-400/20 bg-slate-950/80 p-2 flex items-center justify-center max-h-[320px] overflow-hidden">
            {mediaKind === 'video' ? (
              <video
                src={sourceUrl}
                controls
                playsInline
                className="w-full max-h-[300px] object-contain rounded-lg"
              />
            ) : (
              <img
                src={sourceUrl}
                alt="معاينة الصورة قبل التحسين"
                className="max-h-[300px] w-auto object-contain rounded-lg"
              />
            )}
          </div>
        </section>
      )}

      {!sourceFile && (
        <div className="fluent-acrylic rounded-2xl p-8 text-center space-y-2">
          <Sparkles className="h-10 w-10 text-sky-300/80 mx-auto" />
          <h2 className="text-base font-bold text-white">
            استوديو متكامل لرفع نقاء الصور والفيديوهات والحركة البطيئة
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-xl mx-auto leading-relaxed">
            للصور: تنقية Bilateral + تكبير Lanczos3 حتى 4x + ترويسة 300 DPI + PDF.
            للفيديو: تنقية hqdn3d + رفع دقة Lanczos حتى 4K + حركة بطيئة سلسة (0.75x / 0.50x / 0.25x) بتوليد الإطارات البينية.
          </p>
        </div>
      )}
    </div>
  );
};
