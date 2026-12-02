import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  type EnhanceOptions,
  type EnhancedImageResult,
  enhanceImageTo300DpiPng,
  exportEnhancedPngToPdf,
} from '@/src/services/dpiEnhancer';
import {isImageFile, saveBlobToDevice} from '@/src/utils/fileSystem';
import {formatBytes} from '@/src/utils/format';
import {handleRevealPointerMove} from '@/src/utils/reveal';

export const DpiEnhancerTab: React.FC = () => {
  const inputRef = useRef<HTMLInputElement>(null);

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);

  const [options, setOptions] = useState<EnhanceOptions>({
    upscale2x: true,
    sharpnessPercent: 45,
    microContrastPercent: 25,
  });

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<{percent: number; label: string} | null>(
    null
  );
  const [enhancedResult, setEnhancedResult] =
    useState<EnhancedImageResult | null>(null);
  const [previewTab, setPreviewTab] = useState<'enhanced' | 'original'>(
    'enhanced'
  );
  const [statusNotice, setStatusNotice] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  useEffect(() => {
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    };
  }, [sourceUrl]);

  useEffect(() => {
    return () => {
      if (enhancedResult?.previewUrl) {
        URL.revokeObjectURL(enhancedResult.previewUrl);
      }
    };
  }, [enhancedResult]);

  const loadFile = (file: File) => {
    if (!isImageFile(file)) {
      setStatusNotice({
        type: 'error',
        text: 'يرجى اختيار ملف صورة صالح (JPG, PNG, WEBP, AVIF, BMP).',
      });
      return;
    }
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    if (enhancedResult?.previewUrl) {
      URL.revokeObjectURL(enhancedResult.previewUrl);
    }
    setSourceFile(file);
    setSourceUrl(URL.createObjectURL(file));
    setEnhancedResult(null);
    setStatusNotice(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) loadFile(file);
  };

  const handleEnhance = async () => {
    if (!sourceFile) return;
    setIsProcessing(true);
    setStatusNotice(null);
    try {
      const res = await enhanceImageTo300DpiPng(
        sourceFile,
        options,
        (percent, label) => setProgress({percent, label})
      );
      setEnhancedResult(res);
      setPreviewTab('enhanced');
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء تحسين الصورة وحقن ترويسة 300 DPI.',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportPng = async () => {
    if (!enhancedResult) return;
    const res = await saveBlobToDevice(
      enhancedResult.pngBlob,
      enhancedResult.outputFileName,
      'image/png'
    );
    setStatusNotice({type: 'success', text: res.message});
  };

  const handleExportPdf = async () => {
    if (!enhancedResult) return;
    setIsExportingPdf(true);
    try {
      const {pdfBlob, outputFileName} =
        await exportEnhancedPngToPdf(enhancedResult);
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
          err instanceof Error
            ? err.message
            : 'فشل توليد ملف PDF عالي الدقة.',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      <section className="fluent-acrylic rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-white">
              محسن الجودة فائق الدقة <span className="font-tech text-sky-300">300 DPI</span> وتصدير PDF
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              معالجة غير مضغوطة مع حدة التفاصيل، تكبير متعدد المراحل، وحقن ترويسة{' '}
              <span className="font-tech text-sky-300">pHYs = 11811 px/m</span> داخل ملف PNG مباشرة.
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
            <span>{sourceFile ? 'تغيير الصورة' : 'تحميل صورة للتحسين'}</span>
          </button>
        </div>

        {/* Enhancement Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <button
            type="button"
            disabled={isProcessing}
            onClick={() =>
              setOptions((o) => ({...o, upscale2x: !o.upscale2x}))
            }
            onPointerMove={handleRevealPointerMove}
            className={`fluent-reveal flex min-h-[60px] items-center justify-between gap-3 rounded-xl border p-3.5 text-right cursor-pointer ${
              options.upscale2x
                ? 'border-sky-400/60 bg-sky-500/20 text-white'
                : 'border-sky-400/25 bg-slate-950/50 text-slate-300'
            }`}
          >
            <div>
              <div className="text-xs sm:text-sm font-bold">
                مضاعفة الدقة 2×
              </div>
              <div className="text-[11px] text-slate-300">
                Progressive Resampling
              </div>
            </div>
            <span className="font-tech text-xs font-bold text-sky-300">
              {options.upscale2x ? '2X ON' : '1X'}
            </span>
          </button>

          <div className="rounded-xl border border-sky-400/20 bg-slate-950/50 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-1">
              <span>حدة التفاصيل (Unsharp Mask)</span>
              <span className="font-tech text-sky-300">
                {options.sharpnessPercent}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={options.sharpnessPercent}
              onChange={(e) =>
                setOptions((o) => ({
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
                {options.microContrastPercent}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={options.microContrastPercent}
              onChange={(e) =>
                setOptions((o) => ({
                  ...o,
                  microContrastPercent: Number(e.target.value),
                }))
              }
              className="fluent-slider w-full"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={!sourceFile || isProcessing}
          onClick={handleEnhance}
          onPointerMove={handleRevealPointerMove}
          className="fluent-reveal flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-xl border border-sky-300/60 bg-gradient-to-r from-sky-500/80 to-blue-600/80 px-5 text-sm sm:text-base font-bold text-white shadow-lg cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Wand2 className="h-5 w-5 text-sky-100" />
          <span>
            {isProcessing
              ? 'جاري المعالجة وحقن بيانات 300 DPI...'
              : 'معالجة وتحويل إلى PNG بدقة 300 DPI'}
          </span>
        </button>

        {isProcessing && progress && (
          <div className="rounded-xl border border-sky-400/35 bg-slate-950/70 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs sm:text-sm">
              <span className="font-semibold text-sky-100">{progress.label}</span>
              <span className="font-tech font-bold text-sky-300">
                {progress.percent}%
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-[width] duration-150"
                style={{width: `${progress.percent}%`}}
              />
            </div>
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

      {/* Verified Metadata & Export Panel */}
      {enhancedResult && (
        <section className="fluent-acrylic rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-white">
              <CheckCircle2 className="h-5 w-5 text-emerald-300" />
              <span>تم التحقق من ترويسة الملف الثنائية (Binary pHYs Verified)</span>
            </div>
            <span className="font-tech text-xs text-sky-300">
              {formatBytes(enhancedResult.metadata.fileSize)}
            </span>
          </div>

          {/* Verified Technical Readout */}
          <div
            dir="ltr"
            className="rounded-xl border border-sky-400/30 bg-slate-950/75 p-3.5 font-tech text-xs sm:text-sm text-sky-100 flex flex-wrap items-center gap-x-3 gap-y-1.5"
          >
            <span>Format: {enhancedResult.metadata.format}</span>
            <span className="text-sky-500" aria-hidden="true">
              |
            </span>
            <span>Bit Depth: {enhancedResult.metadata.bitDepthLabel}</span>
            <span className="text-sky-500" aria-hidden="true">
              |
            </span>
            <span className="text-emerald-300 font-bold">
              DPI: {enhancedResult.metadata.dpiX} x {enhancedResult.metadata.dpiY}
            </span>
            <span className="text-sky-500" aria-hidden="true">
              |
            </span>
            <span>
              Dimensions: {enhancedResult.metadata.width} ×{' '}
              {enhancedResult.metadata.height} px
            </span>
            <span className="text-sky-500" aria-hidden="true">
              |
            </span>
            <span className="text-sky-300">
              pHYs: {enhancedResult.metadata.pixelsPerMeterX} px/m
            </span>
          </div>

          {/* Preview Switcher */}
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

              <div className="rounded-2xl border border-sky-400/25 bg-slate-950/85 p-2 flex items-center justify-center max-h-[380px] overflow-hidden">
                <img
                  src={
                    previewTab === 'enhanced'
                      ? enhancedResult.previewUrl
                      : sourceUrl
                  }
                  alt={
                    previewTab === 'enhanced'
                      ? 'الصورة المحسنة بدقة 300 DPI'
                      : 'الصورة الأصلية'
                  }
                  className="max-h-[350px] w-auto object-contain rounded-lg"
                />
              </div>
            </div>
          )}

          {/* Dual Export Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={handleExportPng}
              onPointerMove={handleRevealPointerMove}
              className="fluent-reveal flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-sky-400/60 bg-sky-500/25 px-4 text-xs sm:text-sm font-bold text-white cursor-pointer"
            >
              <Download className="h-4 w-4 text-sky-300 shrink-0" />
              <span>تصدير PNG بدقة 300 DPI</span>
            </button>

            <button
              type="button"
              disabled={isExportingPdf}
              onClick={handleExportPdf}
              onPointerMove={handleRevealPointerMove}
              className="fluent-reveal flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-cyan-400/55 bg-blue-600/35 px-4 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
            >
              <FileText className="h-4 w-4 text-cyan-200 shrink-0" />
              <span>
                {isExportingPdf
                  ? 'جاري تجهيز ملف PDF...'
                  : 'تصدير PDF بنفس الجودة'}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* Empty Preview when only source loaded */}
      {sourceUrl && !enhancedResult && !isProcessing && (
        <section className="fluent-acrylic rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between text-xs sm:text-sm">
            <span className="font-semibold text-white truncate">
              الصورة الجاهزة للمعالجة: {sourceFile?.name}
            </span>
            <span className="font-tech text-sky-300 shrink-0">
              {sourceFile ? formatBytes(sourceFile.size) : ''}
            </span>
          </div>
          <div className="rounded-xl border border-sky-400/20 bg-slate-950/75 p-2 flex items-center justify-center max-h-[300px] overflow-hidden">
            <img
              src={sourceUrl}
              alt="معاينة الصورة قبل التحسين"
              className="max-h-[280px] w-auto object-contain rounded-lg"
            />
          </div>
        </section>
      )}

      {!sourceFile && (
        <div className="fluent-acrylic rounded-2xl p-8 text-center space-y-2">
          <Sparkles className="h-10 w-10 text-sky-300/80 mx-auto" />
          <h2 className="text-base font-bold text-white">
            حول صورك إلى ملفات طباعة احترافية 300 DPI
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-lg mx-auto leading-relaxed">
            يعمل المحرك على تحسين الحدة والتباين ومضاعفة الدقة دون أي فقدان للبيانات،
            ثم يحقن ترويسة 300 DPI حقيقية ويصدر PDF مطابقاً للأبعاد المطبوعة.
          </p>
        </div>
      )}
    </div>
  );
};
