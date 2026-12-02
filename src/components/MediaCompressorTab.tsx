import React, {useRef, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileVideo,
  Image as ImageIcon,
  Lock,
  Sliders,
  Upload,
  Zap,
} from 'lucide-react';
import {CompressionReviewModal} from '@/src/components/CompressionReviewModal';
import {
  type CompressionOptions,
  type CompressionProgress,
  type CompressionResult,
  type ImageOutputFormat,
  type QualityPreset,
  type ResolutionOption,
  type VideoFpsOption,
  type VideoOutputFormat,
  compressImageFile,
  compressVideoFile,
  getPresetQualityPercent,
} from '@/src/services/mediaCompressor';
import {
  type ScannedFileEntry,
  deleteOriginalFileEntry,
  isImageFile,
  isVideoFile,
  pickSingleFileWithHandle,
  saveBlobToDevice,
} from '@/src/utils/fileSystem';
import {formatBytes} from '@/src/utils/format';
import {handleRevealPointerMove} from '@/src/utils/reveal';

export const MediaCompressorTab: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedEntry, setSelectedEntry] = useState<ScannedFileEntry | null>(
    null
  );
  const [mediaKind, setMediaKind] = useState<'image' | 'video' | null>(null);

  const [options, setOptions] = useState<CompressionOptions>({
    qualityPreset: 'balanced',
    customQualityPercent: 78,
    fps: 'original',
    resolution: 'original',
    customScalePercent: 75,
    preserveAudioCopy: true,
    imageOutputFormat: 'webp',
    videoOutputFormat: 'mp4',
  });

  const [isCompressing, setIsCompressing] = useState(false);
  const [progress, setProgress] = useState<CompressionProgress | null>(null);
  const [compressionResult, setCompressionResult] =
    useState<CompressionResult | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'info' | 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const assignFileEntry = (entry: ScannedFileEntry) => {
    if (isVideoFile(entry.file)) {
      setMediaKind('video');
      setSelectedEntry(entry);
      setCompressionResult(null);
      setStatusNotice(null);
    } else if (isImageFile(entry.file)) {
      setMediaKind('image');
      setSelectedEntry(entry);
      setCompressionResult(null);
      setStatusNotice(null);
    } else {
      setStatusNotice({
        type: 'error',
        text: 'الصيغة غير مدعومة. يدعم المحرك الصور (JPG, PNG, WEBP, AVIF) والفيديو (MP4, WEBM, MOV).',
      });
    }
  };

  const handleNativePick = async () => {
    const res = await pickSingleFileWithHandle({
      'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.avif'],
      'video/*': ['.mp4', '.webm', '.mov', '.m4v'],
    });
    if (res.fallbackNeeded) {
      if (res.reason) {
        setStatusNotice({type: 'info', text: res.reason});
      }
      fileInputRef.current?.click();
      return;
    }
    if (res.entry) {
      assignFileEntry(res.entry);
    }
  };

  const handleFallbackFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    assignFileEntry({
      id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
      file,
      relativePath: file.name,
    });
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    assignFileEntry({
      id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
      file,
      relativePath: file.name,
    });
  };

  const handleStartCompression = async () => {
    if (!selectedEntry || !mediaKind) return;
    setIsCompressing(true);
    setStatusNotice(null);
    setProgress({percent: 2, stageLabel: 'جاري بدء عملية الضغط المحلية...'});

    try {
      const result =
        mediaKind === 'video'
          ? await compressVideoFile(selectedEntry.file, options, (p) =>
              setProgress(p)
            )
          : await compressImageFile(selectedEntry.file, options, (p) =>
              setProgress(p)
            );
      setCompressionResult(result);
      setReviewOpen(true);
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'حدث خطأ غير متوقع أثناء معالجة الملف.',
      });
    } finally {
      setIsCompressing(false);
    }
  };

  const handleExportOnly = async () => {
    if (!compressionResult) return;
    const saveRes = await saveBlobToDevice(
      compressionResult.blob,
      compressionResult.outputFileName,
      compressionResult.mimeType
    );
    setReviewOpen(false);
    setStatusNotice({type: 'success', text: saveRes.message});
  };

  const handleDeleteOriginalAndSave = async () => {
    if (!compressionResult || !selectedEntry) return;
    const saveRes = await saveBlobToDevice(
      compressionResult.blob,
      compressionResult.outputFileName,
      compressionResult.mimeType
    );
    const delRes = await deleteOriginalFileEntry(selectedEntry);
    setReviewOpen(false);
    if (delRes.deleted) {
      setSelectedEntry(null);
      setMediaKind(null);
      setCompressionResult(null);
      setStatusNotice({
        type: 'success',
        text: `${saveRes.message} ${delRes.message}`,
      });
    } else {
      setStatusNotice({
        type: 'warning',
        text: `${saveRes.message} — ${delRes.message}`,
      });
    }
  };

  const handleKeepBoth = async () => {
    if (!compressionResult) return;
    const saveRes = await saveBlobToDevice(
      compressionResult.blob,
      compressionResult.outputFileName,
      compressionResult.mimeType
    );
    setReviewOpen(false);
    setStatusNotice({
      type: 'success',
      text: `${saveRes.message} تم الاحتفاظ بالملف الأصلي والملف المضغوط معاً.`,
    });
  };

  const activeQualityPercent = getPresetQualityPercent(
    options.qualityPreset,
    options.customQualityPercent
  );

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,video/quicktime,.mov,.mp4,.webm"
        onChange={handleFallbackFileInput}
        className="hidden"
      />

      {/* File Selection Dropzone */}
      <section
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        className="fluent-acrylic rounded-2xl p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-white">
              ضاغط الصور والفيديوهات الاحترافي
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              ضغط فعلي عبر <span className="font-tech text-sky-300">FFmpeg WebAssembly</span>{' '}
              ومحرك الصور المحلي مع قفل مزامنة الصوت <span className="font-tech text-sky-300">A/V Sync</span>.
            </p>
          </div>
          {selectedEntry && (
            <div className="flex items-center gap-2 text-xs text-sky-200 font-tech shrink-0">
              {mediaKind === 'video' ? (
                <FileVideo className="h-4 w-4 text-sky-300" />
              ) : (
                <ImageIcon className="h-4 w-4 text-sky-300" />
              )}
              <span>{formatBytes(selectedEntry.file.size)}</span>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-dashed border-sky-400/35 bg-slate-950/45 p-5 sm:p-7 text-center space-y-4">
          {selectedEntry ? (
            <div className="space-y-2">
              <div className="text-sm sm:text-base font-bold text-white break-all">
                {selectedEntry.file.name}
              </div>
              <div className="text-xs text-slate-300 font-tech">
                {mediaKind === 'video' ? 'فيديو' : 'صورة'} ·{' '}
                {formatBytes(selectedEntry.file.size)} ·{' '}
                {selectedEntry.file.type || 'وسائط محلية'}
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Upload className="h-9 w-9 text-sky-300 mx-auto" />
              <div className="text-sm sm:text-base font-semibold text-white">
                اسحب صورة أو فيديو هنا، أو اختر ملفاً من جهازك
              </div>
              <div className="text-xs text-slate-400 font-tech">
                JPG · PNG · WEBP · AVIF · MP4 · WEBM · MOV
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={isCompressing}
              onClick={handleNativePick}
              onPointerMove={handleRevealPointerMove}
              className="fluent-reveal inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-sky-400/55 bg-sky-500/20 px-5 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
            >
              <Upload className="h-4 w-4 text-sky-300" />
              <span>
                {selectedEntry ? 'تغيير الملف المختار' : 'اختيار ملف (يدعم حذف الأصل)'}
              </span>
            </button>

            <button
              type="button"
              disabled={isCompressing}
              onClick={() => fileInputRef.current?.click()}
              onPointerMove={handleRevealPointerMove}
              className="fluent-reveal inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-sky-400/30 bg-slate-900/65 px-4 text-xs sm:text-sm font-semibold text-slate-200 cursor-pointer disabled:opacity-50"
            >
              <span>منتقي المتصفح القياسي</span>
            </button>
          </div>
        </div>

        {/* Granular Quality & Encoding Controls */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Sliders className="h-4 w-4 text-sky-300" />
            <span>إعدادات الضغط والجودة الدقيقة</span>
          </div>

          {/* Quality Presets: Max 4 buttons in 1 row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                {id: 'ultra', label: 'فائق الجودة (90%)'},
                {id: 'balanced', label: 'متوازن (75%)'},
                {id: 'high', label: 'ضغط عالٍ (50%)'},
                {id: 'custom', label: 'مخصص (CRF)'},
              ] as Array<{id: QualityPreset; label: string}>
            ).map((preset) => {
              const active = options.qualityPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isCompressing}
                  onClick={() =>
                    setOptions((o) => ({...o, qualityPreset: preset.id}))
                  }
                  onPointerMove={handleRevealPointerMove}
                  className={`fluent-reveal min-h-[46px] rounded-xl border px-2 py-2 text-[11px] sm:text-xs font-bold leading-tight break-words cursor-pointer ${
                    active
                      ? 'border-sky-400 bg-sky-500/30 text-white shadow-[0_0_16px_rgba(0,168,255,0.35)]'
                      : 'border-sky-400/25 bg-slate-950/50 text-slate-300'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {options.qualityPreset === 'custom' && (
            <div className="rounded-xl border border-sky-400/20 bg-slate-950/45 p-3.5">
              <div className="flex items-center justify-between text-xs sm:text-sm mb-1">
                <span className="font-semibold text-slate-200">
                  نسبة الجودة المخصصة
                </span>
                <span className="font-tech font-bold text-sky-300">
                  {activeQualityPercent}%
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={98}
                step={1}
                value={options.customQualityPercent}
                onChange={(e) =>
                  setOptions((o) => ({
                    ...o,
                    customQualityPercent: Number(e.target.value),
                  }))
                }
                className="fluent-slider w-full"
              />
            </div>
          )}

          {/* Dropdowns Row 1: Max 2 side-by-side */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="resolution-select"
                className="block text-xs font-semibold text-slate-300"
              >
                الدقة المستهدفة (Resolution / Scale)
              </label>
              <select
                id="resolution-select"
                value={options.resolution}
                disabled={isCompressing}
                onChange={(e) =>
                  setOptions((o) => ({
                    ...o,
                    resolution: e.target.value as ResolutionOption,
                  }))
                }
                className="min-h-[46px] w-full rounded-xl border border-sky-400/30 bg-slate-950/75 px-3 text-sm text-white focus:border-sky-400 focus:outline-none"
              >
                <option value="original">الأصلية (100%)</option>
                <option value="1080p">Full HD (1080p)</option>
                <option value="720p">HD (720p)</option>
                <option value="480p">SD (480p)</option>
                <option value="custom">نسبة مئوية مخصصة</option>
              </select>
            </div>

            {mediaKind === 'image' ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="image-format-select"
                  className="block text-xs font-semibold text-slate-300"
                >
                  صيغة الصورة النهائية
                </label>
                <select
                  id="image-format-select"
                  value={options.imageOutputFormat}
                  disabled={isCompressing}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      imageOutputFormat: e.target.value as ImageOutputFormat,
                    }))
                  }
                  className="min-h-[46px] w-full rounded-xl border border-sky-400/30 bg-slate-950/75 px-3 text-sm text-white focus:border-sky-400 focus:outline-none"
                >
                  <option value="webp">WebP (أعلى ضغط وجودة)</option>
                  <option value="jpeg">JPG / JPEG</option>
                  <option value="png">PNG</option>
                  <option value="avif">AVIF (الجيل الحديث)</option>
                  <option value="original">نفس الصيغة الأصلية</option>
                </select>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="video-format-select"
                  className="block text-xs font-semibold text-slate-300"
                >
                  حاوية الفيديو النهائية
                </label>
                <select
                  id="video-format-select"
                  value={options.videoOutputFormat}
                  disabled={isCompressing}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      videoOutputFormat: e.target.value as VideoOutputFormat,
                    }))
                  }
                  className="min-h-[46px] w-full rounded-xl border border-sky-400/30 bg-slate-950/75 px-3 text-sm text-white focus:border-sky-400 focus:outline-none"
                >
                  <option value="mp4">MP4 (H.264 — توافق شامل)</option>
                  <option value="mov">MOV (QuickTime H.264)</option>
                  <option value="webm">WEBM (VP8 / Opus)</option>
                </select>
              </div>
            )}
          </div>

          {options.resolution === 'custom' && (
            <div className="rounded-xl border border-sky-400/20 bg-slate-950/45 p-3.5">
              <div className="flex items-center justify-between text-xs sm:text-sm mb-1">
                <span className="font-semibold text-slate-200">
                  نسبة تحجيم الأبعاد
                </span>
                <span className="font-tech font-bold text-sky-300">
                  {options.customScalePercent}%
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                step={5}
                value={options.customScalePercent}
                onChange={(e) =>
                  setOptions((o) => ({
                    ...o,
                    customScalePercent: Number(e.target.value),
                  }))
                }
                className="fluent-slider w-full"
              />
            </div>
          )}

          {/* Video-specific row: FPS selector + Audio Preservation Lock */}
          {mediaKind !== 'image' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div className="space-y-1.5">
                <label
                  htmlFor="fps-select"
                  className="block text-xs font-semibold text-slate-300"
                >
                  معدل الإطارات (FPS)
                </label>
                <select
                  id="fps-select"
                  value={options.fps}
                  disabled={isCompressing}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      fps: e.target.value as VideoFpsOption,
                    }))
                  }
                  className="min-h-[46px] w-full rounded-xl border border-sky-400/30 bg-slate-950/75 px-3 text-sm text-white focus:border-sky-400 focus:outline-none"
                >
                  <option value="original">الأصلي (Original FPS)</option>
                  <option value="60">60 FPS</option>
                  <option value="30">30 FPS</option>
                  <option value="24">24 FPS (سينمائي)</option>
                  <option value="15">15 FPS (حجم فائق الصغر)</option>
                </select>
              </div>

              <button
                type="button"
                disabled={isCompressing}
                onClick={() =>
                  setOptions((o) => ({
                    ...o,
                    preserveAudioCopy: !o.preserveAudioCopy,
                  }))
                }
                onPointerMove={handleRevealPointerMove}
                className={`fluent-reveal flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 text-xs sm:text-sm font-semibold cursor-pointer ${
                  options.preserveAudioCopy
                    ? 'border-sky-400/60 bg-sky-500/20 text-white'
                    : 'border-sky-400/25 bg-slate-950/55 text-slate-300'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-sky-300 shrink-0" />
                  <span>قفل حفظ وتزامن الصوت الأصلي</span>
                </span>
                <span className="font-tech text-xs text-sky-300">
                  {options.preserveAudioCopy ? 'ON' : 'AAC'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Execute Compression CTA */}
        <button
          type="button"
          disabled={!selectedEntry || isCompressing}
          onClick={handleStartCompression}
          onPointerMove={handleRevealPointerMove}
          className="fluent-reveal flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-xl border border-sky-300/60 bg-gradient-to-r from-sky-500/80 to-blue-600/80 px-5 text-sm sm:text-base font-bold text-white shadow-lg cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Zap className="h-5 w-5 text-sky-100" />
          <span>
            {isCompressing
              ? 'جاري التنفيذ محلياً...'
              : 'بدء الضغط الاحترافي والمعاينة'}
          </span>
        </button>

        {/* Real Progress Bar */}
        {isCompressing && progress && (
          <div className="rounded-xl border border-sky-400/35 bg-slate-950/70 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
              <span className="font-semibold text-sky-100">
                {progress.stageLabel}
              </span>
              <span className="font-tech font-bold text-sky-300 shrink-0">
                {progress.percent}%
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-[width] duration-150"
                style={{width: `${progress.percent}%`}}
              />
            </div>
            {progress.detail && (
              <div className="font-tech text-[11px] text-slate-400">
                {progress.detail}
              </div>
            )}
          </div>
        )}

        {/* Re-open Review Modal button if result already exists */}
        {compressionResult && !isCompressing && !reviewOpen && (
          <button
            type="button"
            onClick={() => setReviewOpen(true)}
            onPointerMove={handleRevealPointerMove}
            className="fluent-reveal flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/15 text-xs sm:text-sm font-semibold text-sky-100 cursor-pointer"
          >
            <CheckCircle2 className="h-4 w-4 text-sky-300" />
            <span>فتح نافذة المراجعة والمقارنة للنتيجة الأخيرة</span>
          </button>
        )}

        {/* Status Alert */}
        {statusNotice && (
          <div
            role="alert"
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
              statusNotice.type === 'error'
                ? 'border-rose-400/40 bg-rose-950/45 text-rose-100'
                : statusNotice.type === 'warning'
                ? 'border-amber-400/40 bg-amber-950/40 text-amber-100'
                : statusNotice.type === 'success'
                ? 'border-emerald-400/40 bg-emerald-950/40 text-emerald-100'
                : 'border-sky-400/30 bg-sky-950/40 text-sky-100'
            }`}
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{statusNotice.text}</span>
          </div>
        )}
      </section>

      {/* Post-Compression Review & Decision Modal */}
      {compressionResult && selectedEntry && mediaKind && (
        <CompressionReviewModal
          isOpen={reviewOpen}
          mediaKind={mediaKind}
          originalFile={selectedEntry.file}
          result={compressionResult}
          supportsDirectDelete={Boolean(
            selectedEntry.handle || selectedEntry.parentHandle
          )}
          onClose={() => setReviewOpen(false)}
          onExportOnly={handleExportOnly}
          onDeleteOriginalAndSave={handleDeleteOriginalAndSave}
          onKeepBoth={handleKeepBoth}
        />
      )}
    </div>
  );
};
