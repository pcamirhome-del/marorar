import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  Eye,
  FolderOpen,
  Images,
  Layers,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  type AnalyzedImageItem,
  type DuplicateGroup,
  type ScanProgress,
  runDuplicateScanWorker,
} from '@/src/services/duplicateScanner';
import {
  type ScannedFileEntry,
  deleteOriginalFileEntry,
  fileListToEntries,
  isImageFile,
  pickDirectoryWithHandles,
  supportsFileSystemAccess,
} from '@/src/utils/fileSystem';
import {formatBytes} from '@/src/utils/format';
import {handleRevealPointerMove} from '@/src/utils/reveal';

export const DuplicateScannerTab: React.FC = () => {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);

  const [similarityThreshold, setSimilarityThreshold] = useState<number>(90);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [summary, setSummary] = useState<{
    scannedCount: number;
    failedCount: number;
    supportsDirectDelete: boolean;
  } | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'info' | 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [previewItem, setPreviewItem] = useState<AnalyzedImageItem | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Clean up generated preview ObjectURLs when groups change or unmount
  useEffect(() => {
    return () => {
      for (const g of groups) {
        for (const item of g.items) {
          URL.revokeObjectURL(item.previewUrl);
        }
      }
    };
  }, [groups]);

  const startScanEntries = async (
    entries: ScannedFileEntry[],
    directDeleteCapable: boolean,
    initialWarning?: string
  ) => {
    if (entries.length === 0) {
      if (initialWarning) {
        setStatusNotice({type: 'warning', text: initialWarning});
      } else {
        setStatusNotice({
          type: 'info',
          text: 'لم يتم العثور على صور صالحة في المسار المختار.',
        });
      }
      return;
    }

    // Revoke previous group URLs before resetting
    for (const g of groups) {
      for (const item of g.items) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }

    setGroups([]);
    setSelectedIds(new Set());
    setSummary(null);
    setStatusNotice(
      initialWarning ? {type: 'warning', text: initialWarning} : null
    );
    setIsScanning(true);
    setScanProgress({processed: 0, total: entries.length, fileName: ''});

    try {
      const result = await runDuplicateScanWorker(
        entries,
        similarityThreshold,
        (prog) => setScanProgress(prog)
      );
      setGroups(result.groups);
      setSummary({
        scannedCount: result.scannedCount,
        failedCount: result.failedCount,
        supportsDirectDelete: directDeleteCapable,
      });

      if (result.groups.length === 0) {
        setStatusNotice({
          type: 'success',
          text: `تم فحص ${result.scannedCount} صورة محلياً ولم يتم العثور على أي صور مكررة أو متشابهة بنسبة ${similarityThreshold}% فأعلى.`,
        });
      }
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء فحص الصور في الخلفية.',
      });
    } finally {
      setIsScanning(false);
      setScanProgress(null);
    }
  };

  const handlePickDirectoryNative = async () => {
    try {
      const res = await pickDirectoryWithHandles(isImageFile);
      if (res.fallbackReason && res.entries.length === 0) {
        setStatusNotice({type: 'warning', text: res.fallbackReason});
        folderInputRef.current?.click();
        return;
      }
      if (res.entries.length > 0) {
        await startScanEntries(res.entries, res.supportsDirectDelete);
      }
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر فتح منتقي المجلدات.',
      });
    }
  };

  const handleFallbackInput = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const entries = fileListToEntries(files, isImageFile);
    e.target.value = '';
    await startScanEntries(entries, false);
  };

  const handleSelectAllDuplicates = () => {
    const next = new Set<string>();
    for (const g of groups) {
      for (const item of g.items) {
        if (!item.isBest) {
          next.add(item.entry.id);
        }
      }
    }
    setSelectedIds(next);
  };

  const toggleSelectItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalSelectedBytes = groups.reduce((acc, g) => {
    return (
      acc +
      g.items
        .filter((item) => selectedIds.has(item.entry.id))
        .reduce((s, item) => s + item.entry.file.size, 0)
    );
  }, 0);

  const handleExecuteDeleteSelected = async () => {
    if (selectedIds.size === 0) return;
    setIsDeleting(true);

    let deletedFromDisk = 0;
    let sandboxBlocked = 0;
    const deletedNames: string[] = [];

    const allItems = groups.flatMap((g) => g.items);
    const toRemove = allItems.filter((item) => selectedIds.has(item.entry.id));

    for (const item of toRemove) {
      const res = await deleteOriginalFileEntry(item.entry);
      if (res.deleted) {
        deletedFromDisk++;
        deletedNames.push(item.entry.file.name);
      } else {
        sandboxBlocked++;
      }
    }

    // Remove deleted items (or cleared items if direct delete succeeded) from UI groups
    if (deletedFromDisk > 0) {
      setGroups((prev) =>
        prev
          .map((g) => ({
            ...g,
            items: g.items.filter((item) => !selectedIds.has(item.entry.id)),
          }))
          .filter((g) => g.items.length >= 2)
      );
      setSelectedIds(new Set());
    }

    setConfirmDeleteOpen(false);
    setIsDeleting(false);

    if (deletedFromDisk > 0 && sandboxBlocked === 0) {
      setStatusNotice({
        type: 'success',
        text: `تم حذف ${deletedFromDisk} صورة مكررة نهائياً من جهازك بنجاح (${deletedNames.slice(0, 3).join('، ')}${deletedNames.length > 3 ? '...' : ''}).`,
      });
    } else if (sandboxBlocked > 0) {
      setStatusNotice({
        type: 'warning',
        text:
          deletedFromDisk > 0
            ? `تم حذف ${deletedFromDisk} ملفاً مباشرة، وتعذر حذف ${sandboxBlocked} ملفاً بسبب وضع الحماية (Sandbox). لإتاحة الحذف المباشر استخدم زر "فحص مجلد كامل (حذف مباشر)" في Chrome/Edge.`
            : 'المتصفح يمنع حذف الملفات المختارة عبر منتقي الملفات القياسي (أو على iOS Safari). لحذفها مباشرة على Android/Desktop استخدم زر "فحص مجلد كامل (حذف مباشر)" ومنح صلاحية الكتابة، أو احذف الأسماء المحددة من مدير الملفات.',
      });
    }
  };

  const progressPercent =
    scanProgress && scanProgress.total > 0
      ? Math.round((scanProgress.processed / scanProgress.total) * 100)
      : 0;

  const duplicateCandidatesCount = groups.reduce(
    (s, g) => s + Math.max(0, g.items.length - 1),
    0
  );

  return (
    <div className="space-y-5">
      {/* Hidden compatibility file inputs */}
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        accept="image/*"
        onChange={handleFallbackInput}
        className="hidden"
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={handleFallbackInput}
        className="hidden"
      />

      {/* Top Control & Input Panel */}
      <section className="fluent-acrylic rounded-2xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-white">
              ماسح الصور المكررة والمتشابهة
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              تحليل محلي مزدوج ببصمة <span className="font-tech text-sky-300">SHA-256</span> للتطابق التام وبصمة{' '}
              <span className="font-tech text-sky-300">dHash 64-bit</span> للصور المتشابهة دون رفع أي ملفات.
            </p>
          </div>
          {summary && (
            <div className="flex items-center gap-3 text-xs text-slate-300 shrink-0">
              <span>
                تم فحص:{' '}
                <strong className="font-tech text-sky-200">
                  {summary.scannedCount}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                مجموعات مكررة:{' '}
                <strong className="font-tech text-sky-200">
                  {groups.length}
                </strong>
              </span>
            </div>
          )}
        </div>

        {/* Similarity Threshold Slider */}
        <div className="rounded-xl border border-sky-400/20 bg-slate-950/45 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2 mb-1">
            <label
              htmlFor="similarity-slider"
              className="text-xs sm:text-sm font-semibold text-slate-200"
            >
              عتبة التشابه البصري (dHash Similarity)
            </label>
            <span className="font-tech text-sm font-bold text-sky-300">
              {similarityThreshold}%
            </span>
          </div>
          <input
            id="similarity-slider"
            type="range"
            min={75}
            max={100}
            step={1}
            value={similarityThreshold}
            onChange={(e) => setSimilarityThreshold(Number(e.target.value))}
            className="fluent-slider w-full"
          />
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>75% (صور متقاربة)</span>
            <span>90% (موصى به للقطات المتتالية)</span>
            <span>100% (تطابق بصري تام)</span>
          </div>
        </div>

        {/* Action Picker Buttons (Max 4 in row, clean wrapping) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            disabled={isScanning}
            onClick={handlePickDirectoryNative}
            onPointerMove={handleRevealPointerMove}
            className="fluent-reveal flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-sky-400/55 bg-sky-500/20 px-4 py-2.5 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
          >
            <FolderOpen className="h-4 w-4 text-sky-300 shrink-0" />
            <span>
              {supportsFileSystemAccess()
                ? 'فحص مجلد كامل (حذف مباشر)'
                : 'فحص مجلد كامل'}
            </span>
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => folderInputRef.current?.click()}
            onPointerMove={handleRevealPointerMove}
            className="fluent-reveal flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-sky-400/30 bg-slate-900/60 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-100 cursor-pointer disabled:opacity-50"
          >
            <Layers className="h-4 w-4 text-sky-300 shrink-0" />
            <span>اختيار مجلد (وضع التوافق)</span>
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => filesInputRef.current?.click()}
            onPointerMove={handleRevealPointerMove}
            className="fluent-reveal flex min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-sky-400/30 bg-slate-900/60 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-100 cursor-pointer disabled:opacity-50"
          >
            <Images className="h-4 w-4 text-sky-300 shrink-0" />
            <span>اختيار صور متعددة</span>
          </button>
        </div>

        {/* Real-time Web Worker Progress Bar */}
        {isScanning && scanProgress && (
          <div className="rounded-xl border border-sky-400/30 bg-slate-950/65 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
              <span className="font-semibold text-sky-200 truncate">
                جاري التحليل في المعالج الخلفي: {scanProgress.fileName || '...'}
              </span>
              <span className="font-tech font-bold text-sky-300 shrink-0">
                {scanProgress.processed} / {scanProgress.total} ({progressPercent}%)
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-[width] duration-150"
                style={{width: `${progressPercent}%`}}
              />
            </div>
          </div>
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

      {/* Bulk Decision Bar when duplicates exist */}
      {groups.length > 0 && (
        <section className="fluent-acrylic rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-white">
              تم رصد <span className="font-tech text-sky-300">{duplicateCandidatesCount}</span>{' '}
              صورة مكررة قابلة للتنظيف
            </div>
            <div className="text-xs text-slate-300">
              المحدد حالياً:{' '}
              <span className="font-tech text-sky-200 font-semibold">
                {selectedIds.size}
              </span>{' '}
              ملف · المساحة المستردة:{' '}
              <span className="font-tech text-emerald-300 font-semibold">
                {formatBytes(totalSelectedBytes)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAllDuplicates}
              onPointerMove={handleRevealPointerMove}
              className="fluent-reveal flex min-h-[44px] items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/20 px-3.5 text-xs sm:text-sm font-bold text-sky-100 cursor-pointer"
            >
              <Sparkles className="h-4 w-4 text-sky-300 shrink-0" />
              <span>الإبقاء على الأفضل جودة وتحديد المكرر</span>
            </button>

            {selectedIds.size > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="min-h-[44px] rounded-xl border border-slate-500/40 bg-slate-900/60 px-3.5 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  إلغاء التحديد
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  onPointerMove={handleRevealPointerMove}
                  className="fluent-reveal flex min-h-[44px] items-center gap-2 rounded-xl border border-rose-400/55 bg-rose-600/80 px-4 text-xs sm:text-sm font-bold text-white cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                  <span>حذف المحدد ({selectedIds.size})</span>
                </button>
              </>
            )}
          </div>
        </section>
      )}

      {/* Duplicate Groups List */}
      {groups.length > 0 && (
        <div className="space-y-4">
          {groups.map((group, gIdx) => {
            const recoverable = group.items
              .slice(1)
              .reduce((sum, item) => sum + item.entry.file.size, 0);
            return (
              <div
                key={group.groupId}
                className="fluent-acrylic rounded-2xl p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 pb-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                    <span className="font-bold text-white">
                      المجموعة #{gIdx + 1}
                    </span>
                    <span className="text-slate-500" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-semibold text-sky-300">
                      {group.matchType === 'exact'
                        ? 'تطابق تام 100% (SHA-256)'
                        : `تشابه بصري ${group.similarityPercent}% (dHash)`}
                    </span>
                    <span className="text-slate-500" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-300">
                      <span className="font-tech">{group.items.length}</span> نسخ
                    </span>
                  </div>
                  <div className="text-xs text-emerald-300 font-tech">
                    توفير متوقع: {formatBytes(recoverable)}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {group.items.map((item) => {
                    const isSelected = selectedIds.has(item.entry.id);
                    return (
                      <div
                        key={item.entry.id}
                        onPointerMove={handleRevealPointerMove}
                        className={`fluent-reveal rounded-xl border p-3 flex flex-col gap-2.5 transition ${
                          isSelected
                            ? 'border-rose-400/70 bg-rose-950/25'
                            : item.isBest
                            ? 'border-sky-400/45 bg-sky-950/25'
                            : 'border-sky-400/20 bg-slate-950/50'
                        }`}
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-slate-950">
                          <img
                            src={item.previewUrl}
                            alt={item.entry.file.name}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            aria-label={`معاينة ${item.entry.file.name}`}
                            className="absolute bottom-2 left-2 flex h-10 w-10 items-center justify-center rounded-lg bg-slate-950/80 border border-sky-400/35 text-sky-200 hover:text-white cursor-pointer"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <div className="absolute top-2 right-2 rounded-md bg-slate-950/85 border border-sky-400/25 px-2 py-0.5 font-tech text-[11px] font-semibold text-sky-200">
                            {item.similarityPercent}%
                          </div>
                        </div>

                        <div className="space-y-1 min-w-0">
                          <div
                            className="text-xs sm:text-sm font-semibold text-white truncate"
                            title={item.entry.relativePath}
                          >
                            {item.entry.file.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-300 font-tech">
                            <span>{formatBytes(item.entry.file.size)}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {item.width}×{item.height}
                            </span>
                          </div>
                          <div className="text-[11px] font-semibold">
                            {item.isBest ? (
                              <span className="inline-flex items-center gap-1 text-sky-300">
                                <CheckCheck className="h-3.5 w-3.5" />
                                الأفضل جودة (مقترح للإبقاء)
                              </span>
                            ) : (
                              <span className="text-slate-400">
                                نسخة مكررة قابلة للحذف
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleSelectItem(item.entry.id)}
                          className={`mt-auto flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border text-xs font-bold transition cursor-pointer ${
                            isSelected
                              ? 'border-rose-400/60 bg-rose-600/80 text-white'
                              : 'border-sky-400/25 bg-slate-900/70 text-slate-200 hover:border-sky-400/50'
                          }`}
                        >
                          <Check className="h-4 w-4 shrink-0" />
                          <span>
                            {isSelected ? 'محدد للحذف' : 'تحديد للحذف'}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Empty State */}
      {!isScanning && groups.length === 0 && !statusNotice && (
        <div className="fluent-acrylic rounded-2xl p-8 text-center space-y-2">
          <Images className="h-10 w-10 text-sky-300/80 mx-auto" />
          <h2 className="text-base font-bold text-white">
            ابدأ بفحص مجلد الصور أو مجموعة ملفات
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-lg mx-auto leading-relaxed">
            تعمل جميع خوارزميات التجزئة والمقارنة داخل جهازك فقط عبر Web Workers.
            لا تغادر صورك جهازك مطلقاً.
          </p>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="fluent-acrylic-strong w-full max-w-md rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-bold text-white">
              تأكيد حذف الصور المكررة المحددة
            </h3>
            <p className="text-xs sm:text-sm leading-relaxed text-slate-200">
              أنت على وشك حذف{' '}
              <strong className="font-tech text-rose-300">
                {selectedIds.size}
              </strong>{' '}
              ملفاً بحجم إجمالي{' '}
              <strong className="font-tech text-emerald-300">
                {formatBytes(totalSelectedBytes)}
              </strong>
              .
              {!summary?.supportsDirectDelete &&
                ' ملاحظة: إذا لم يُفتح المجلد بصلاحية الكتابة المباشرة، قد يمنع المتصفح الحذف التلقائي ويعرض لك التنبيه المناسب.'}
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleExecuteDeleteSelected}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 px-4 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'جاري التنفيذ...' : 'تأكيد الحذف النهائي'}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setConfirmDeleteOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-500/40 bg-slate-800/70 px-4 text-xs sm:text-sm font-semibold text-slate-200 cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Image Preview Lightbox */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="fluent-acrylic-strong max-w-3xl w-full rounded-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-sky-400/20 px-4 py-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate">
                  {previewItem.entry.file.name}
                </div>
                <div className="font-tech text-xs text-slate-300">
                  {previewItem.width}×{previewItem.height} ·{' '}
                  {formatBytes(previewItem.entry.file.size)} · تشابه{' '}
                  {previewItem.similarityPercent}%
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="إغلاق"
                className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900/70 text-slate-200 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center p-2 max-h-[75dvh]">
              <img
                src={previewItem.previewUrl}
                alt={previewItem.entry.file.name}
                className="max-h-[70dvh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
