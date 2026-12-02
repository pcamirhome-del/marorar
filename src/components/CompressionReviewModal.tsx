import React, {useEffect, useMemo, useState} from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  Layers,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {CompressionResult} from '@/src/services/mediaCompressor';
import {formatBytes, formatSavedRatio} from '@/src/utils/format';
import {handleRevealPointerMove} from '@/src/utils/reveal';

interface CompressionReviewModalProps {
  isOpen: boolean;
  mediaKind: 'image' | 'video';
  originalFile: File;
  result: CompressionResult;
  supportsDirectDelete: boolean;
  onClose: () => void;
  onExportOnly: () => Promise<void>;
  onDeleteOriginalAndSave: () => Promise<void>;
  onKeepBoth: () => Promise<void>;
}

export const CompressionReviewModal: React.FC<CompressionReviewModalProps> = ({
  isOpen,
  mediaKind,
  originalFile,
  result,
  supportsDirectDelete,
  onClose,
  onExportOnly,
  onDeleteOriginalAndSave,
  onKeepBoth,
}) => {
  const [previewMode, setPreviewMode] = useState<'compressed' | 'original'>(
    'compressed'
  );
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [confirmDeleteStep, setConfirmDeleteStep] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const compressedUrl = useMemo(
    () => URL.createObjectURL(result.blob),
    [result.blob]
  );
  const originalUrl = useMemo(
    () => URL.createObjectURL(originalFile),
    [originalFile]
  );

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(compressedUrl);
      URL.revokeObjectURL(originalUrl);
    };
  }, [compressedUrl, originalUrl]);

  if (!isOpen) return null;

  const {savedBytes, savedPercent, isSmaller} = formatSavedRatio(
    result.originalSize,
    result.compressedSize
  );

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-5 overflow-y-auto"
    >
      <div className="fluent-acrylic-strong w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-sky-400/20 px-4 sm:px-6 py-3.5">
          <div>
            <h2
              id="review-modal-title"
              className="text-base sm:text-lg font-bold text-white"
            >
              مراجعة الجودة والقرار النهائي
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              عاين الملف المضغوط وتحقق من الوضوح وتزامن الصوت قبل الحفظ أو حذف الأصل
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق المعاينة"
            className="fluent-reveal flex h-11 w-11 items-center justify-center rounded-xl border border-sky-400/25 bg-slate-900/60 text-slate-200 cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Before vs After Comparison Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3">
              <div className="text-xs text-slate-400">الحجم الأصلي</div>
              <div className="font-tech text-sm sm:text-base font-bold text-slate-100 mt-1">
                {formatBytes(result.originalSize)}
              </div>
            </div>
            <div className="rounded-xl border border-sky-400/30 bg-sky-950/40 p-3">
              <div className="text-xs text-sky-300">الحجم بعد الضغط</div>
              <div className="font-tech text-sm sm:text-base font-bold text-sky-200 mt-1">
                {formatBytes(result.compressedSize)}
              </div>
            </div>
            <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3">
              <div className="text-xs text-slate-400">المساحة الموفرة</div>
              <div
                className={`font-tech text-sm sm:text-base font-bold mt-1 ${
                  isSmaller ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {isSmaller
                  ? `-${formatBytes(savedBytes)}`
                  : `+${formatBytes(Math.abs(savedBytes))}`}
              </div>
            </div>
            <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3">
              <div className="text-xs text-slate-400">نسبة التوفير</div>
              <div
                className={`font-tech text-sm sm:text-base font-bold mt-1 ${
                  isSmaller ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {savedPercent.toFixed(1)}%
              </div>
            </div>
          </div>

          {result.audioSyncNote && (
            <div className="flex items-start gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100">
              <CheckCircle2 className="h-4 w-4 text-sky-300 shrink-0 mt-0.5" />
              <span>{result.audioSyncNote}</span>
            </div>
          )}

          {result.formatFallbackNote && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              {result.formatFallbackNote}
            </div>
          )}

          {/* Media Preview Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-sky-400/25 bg-slate-950/60 p-1 gap-1">
              <button
                type="button"
                onClick={() => setPreviewMode('compressed')}
                className={`min-h-[40px] rounded-lg px-3.5 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  previewMode === 'compressed'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                النسخة المضغوطة
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('original')}
                className={`min-h-[40px] rounded-lg px-3.5 text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  previewMode === 'original'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                النسخة الأصلية
              </button>
            </div>

            {mediaKind === 'image' && (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(1, z - 0.5))}
                  disabled={zoomLevel <= 1}
                  className="fluent-reveal flex h-11 w-11 items-center justify-center rounded-xl border border-sky-400/25 bg-slate-950/60 text-slate-200 disabled:opacity-40 cursor-pointer"
                  aria-label="تصغير"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="font-tech text-xs text-sky-200 min-w-[46px] text-center">
                  {zoomLevel.toFixed(1)}x
                </span>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(4, z + 0.5))}
                  disabled={zoomLevel >= 4}
                  className="fluent-reveal flex h-11 w-11 items-center justify-center rounded-xl border border-sky-400/25 bg-slate-950/60 text-slate-200 disabled:opacity-40 cursor-pointer"
                  aria-label="تكبير"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          {/* Interactive Player / Zoom Lightbox */}
          <div className="relative rounded-2xl border border-sky-400/25 bg-slate-950/85 overflow-hidden flex items-center justify-center min-h-[240px] max-h-[420px]">
            {mediaKind === 'video' ? (
              <video
                key={previewMode}
                src={previewMode === 'compressed' ? compressedUrl : originalUrl}
                controls
                playsInline
                className="w-full max-h-[410px] object-contain bg-black"
              />
            ) : (
              <div className="w-full h-[340px] overflow-auto flex items-center justify-center p-2">
                <img
                  src={previewMode === 'compressed' ? compressedUrl : originalUrl}
                  alt={
                    previewMode === 'compressed'
                      ? 'معاينة الصورة المضغوطة'
                      : 'معاينة الصورة الأصلية'
                  }
                  style={{
                    transform: `scale(${zoomLevel})`,
                    transformOrigin: 'center center',
                  }}
                  className="max-h-[320px] w-auto object-contain transition-transform duration-150"
                />
              </div>
            )}
            <div className="pointer-events-none absolute top-2.5 right-2.5 rounded-lg bg-slate-950/80 border border-sky-400/30 px-2.5 py-1 text-[11px] font-semibold text-sky-200 flex items-center gap-1.5">
              <Eye className="h-3.5 w-3.5 text-sky-300" />
              <span>
                {previewMode === 'compressed' ? 'المضغوطة' : 'الأصلية'}
              </span>
            </div>
          </div>

          {/* Delete Original Confirmation Box */}
          {confirmDeleteStep && (
            <div className="rounded-xl border border-rose-400/40 bg-rose-950/40 p-4 space-y-3">
              <p className="text-sm font-semibold text-rose-100">
                تأكيد حذف الملف الأصلي ({originalFile.name})
              </p>
              <p className="text-xs leading-relaxed text-rose-200/90">
                {supportsDirectDelete
                  ? 'سيتم أولاً حفظ النسخة المضغوطة على جهازك، ثم حذف الملف الأصلي نهائياً عبر File System Access API.'
                  : 'سيتم تنزيل النسخة المضغوطة الآن. ونظراً لأن الملف اختير عبر منتقي المتصفح القياسي، سيظهر لك تنبيه إرشادي إذا فرض المتصفح حماية تمنع الحذف التلقائي للأصل.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => runAction('delete', onDeleteOriginalAndSave)}
                  className="min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 px-4 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'delete'
                    ? 'جاري الحفظ والحذف...'
                    : 'نعم، احفظ المضغوط واحذف الأصل'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmDeleteStep(false)}
                  className="min-h-[44px] rounded-xl border border-slate-500/40 bg-slate-800/70 px-4 text-xs sm:text-sm font-semibold text-slate-200 cursor-pointer"
                >
                  تراجع
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom 3 Action Buttons */}
        <div className="border-t border-sky-400/20 bg-slate-950/60 p-4 sm:px-6 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => runAction('export', onExportOnly)}
            onPointerMove={handleRevealPointerMove}
            className="fluent-reveal flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-sky-400/60 bg-sky-500/25 px-4 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
          >
            <Download className="h-4 w-4 text-sky-300 shrink-0" />
            <span>
              {busyAction === 'export' ? 'جاري التصدير...' : 'تصدير وحفظ الملف'}
            </span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => setConfirmDeleteStep(true)}
            onPointerMove={handleRevealPointerMove}
            className="fluent-reveal flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-rose-400/45 bg-rose-500/15 px-4 text-xs sm:text-sm font-bold text-rose-100 cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4 text-rose-300 shrink-0" />
            <span>حذف الأصل والاحتفاظ بالمضغوط</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => runAction('keep', onKeepBoth)}
            onPointerMove={handleRevealPointerMove}
            className="fluent-reveal flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-sky-400/30 bg-slate-800/60 px-4 text-xs sm:text-sm font-semibold text-slate-100 cursor-pointer disabled:opacity-50"
          >
            <Layers className="h-4 w-4 text-sky-300 shrink-0" />
            <span>الاحتفاظ بالاثنين</span>
          </button>
        </div>
      </div>
    </div>
  );
};
