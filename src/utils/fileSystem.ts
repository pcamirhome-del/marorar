export interface ScannedFileEntry {
  id: string;
  file: File;
  relativePath: string;
  handle?: FileSystemFileHandle;
  parentHandle?: FileSystemDirectoryHandle;
}

export interface DirectoryPickResult {
  entries: ScannedFileEntry[];
  supportsDirectDelete: boolean;
  fallbackReason?: string;
}

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'avif',
  'bmp',
  'gif',
]);

export function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return IMAGE_EXTENSIONS.has(ext);
}

export function isVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return ['mp4', 'webm', 'mov', 'm4v', 'mkv'].includes(ext);
}

export function supportsFileSystemAccess(): boolean {
  return (
    typeof window !== 'undefined' &&
    'showDirectoryPicker' in window &&
    typeof (window as unknown as {showDirectoryPicker?: unknown}).showDirectoryPicker === 'function'
  );
}

async function readDirectoryRecursive(
  dirHandle: FileSystemDirectoryHandle,
  prefix: string,
  filterFn: (file: File) => boolean,
  out: ScannedFileEntry[]
): Promise<void> {
  const iterable = dirHandle as unknown as {
    values: () => AsyncIterable<FileSystemHandle>;
  };
  for await (const entry of iterable.values()) {
    if (entry.kind === 'file') {
      const fileHandle = entry as FileSystemFileHandle;
      const file = await fileHandle.getFile();
      if (filterFn(file)) {
        const rel = prefix ? `${prefix}/${file.name}` : file.name;
        out.push({
          id: `${rel}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
          file,
          relativePath: rel,
          handle: fileHandle,
          parentHandle: dirHandle,
        });
      }
    } else if (entry.kind === 'directory') {
      const subDir = entry as FileSystemDirectoryHandle;
      const nextPrefix = prefix ? `${prefix}/${subDir.name}` : subDir.name;
      await readDirectoryRecursive(subDir, nextPrefix, filterFn, out);
    }
  }
}

export async function pickDirectoryWithHandles(
  filterFn: (file: File) => boolean = isImageFile
): Promise<DirectoryPickResult> {
  if (!supportsFileSystemAccess()) {
    return {
      entries: [],
      supportsDirectDelete: false,
      fallbackReason:
        'متصفحك الحالي لا يدعم واجهة File System Access API المباشرة (مثل iOS Safari أو Firefox). استخدم زر اختيار الملفات أو المجلد البديل.',
    };
  }

  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: {mode?: 'read' | 'readwrite'}) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;
    const dirHandle = await picker({mode: 'readwrite'});
    const entries: ScannedFileEntry[] = [];
    await readDirectoryRecursive(dirHandle, '', filterFn, entries);
    return {
      entries,
      supportsDirectDelete: true,
    };
  } catch (err) {
    const error = err as DOMException;
    if (error?.name === 'AbortError') {
      return {entries: [], supportsDirectDelete: true};
    }
    if (error?.name === 'SecurityError' || error?.name === 'NotAllowedError') {
      return {
        entries: [],
        supportsDirectDelete: false,
        fallbackReason:
          'تم حظر الوصول المباشر للمجلد بسبب قيود أمان المتصفح أو الإطار المدمج (iFrame). تم التحويل تلقائياً إلى الوضع القياسي لاختيار الملفات.',
      };
    }
    throw err;
  }
}

export async function pickSingleFileWithHandle(
  accept: Record<string, string[]>
): Promise<{entry: ScannedFileEntry | null; fallbackNeeded: boolean; reason?: string}> {
  const showOpenFilePicker = (
    window as unknown as {
      showOpenFilePicker?: (opts: {
        multiple?: boolean;
        types?: Array<{description: string; accept: Record<string, string[]>}>;
      }) => Promise<FileSystemFileHandle[]>;
    }
  ).showOpenFilePicker;

  if (typeof showOpenFilePicker !== 'function') {
    return {entry: null, fallbackNeeded: true};
  }

  try {
    const handles = await showOpenFilePicker({
      multiple: false,
      types: [{description: 'Media Files', accept}],
    });
    const handle = handles[0];
    if (!handle) return {entry: null, fallbackNeeded: false};
    const file = await handle.getFile();
    return {
      entry: {
        id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
        file,
        relativePath: file.name,
        handle,
      },
      fallbackNeeded: false,
    };
  } catch (err) {
    const error = err as DOMException;
    if (error?.name === 'AbortError') {
      return {entry: null, fallbackNeeded: false};
    }
    return {
      entry: null,
      fallbackNeeded: true,
      reason:
        'تعذر فتح منتقي الملفات المباشر في هذه البيئة؛ استخدم زر الاختيار القياسي لحفظ الملفات أو إدارتها.',
    };
  }
}

export async function deleteOriginalFileEntry(entry: ScannedFileEntry): Promise<{
  deleted: boolean;
  message: string;
}> {
  try {
    if (entry.parentHandle) {
      await entry.parentHandle.removeEntry(entry.file.name);
      return {deleted: true, message: `تم حذف الملف الأصلي "${entry.file.name}" بنجاح.`};
    }

    const handleWithRemove = entry.handle as
      | (FileSystemFileHandle & {remove?: () => Promise<void>})
      | undefined;
    if (handleWithRemove && typeof handleWithRemove.remove === 'function') {
      await handleWithRemove.remove();
      return {deleted: true, message: `تم حذف الملف الأصلي "${entry.file.name}" بنجاح.`};
    }

    return {
      deleted: false,
      message:
        'لا يمكن حذف الملف الأصلي تلقائياً لأن المتصفح يفرض وضع الحماية (Sandbox) على الملفات المختارة عبر الإدخال القياسي. يرجى حذفه يدوياً من مدير الملفات في جهازك بعد حفظ النسخة الجديدة.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'خطأ غير متوقع أثناء الحذف';
    return {
      deleted: false,
      message: `لم يمنح المتصفح صلاحية الحذف المباشر (${msg}). يمكنك حفظ النسخة الجديدة وحذف الأصل يدوياً.`,
    };
  }
}

export async function saveBlobToDevice(
  blob: Blob,
  suggestedName: string,
  mimeType?: string
): Promise<{savedViaPicker: boolean; message: string}> {
  const showSaveFilePicker = (
    window as unknown as {
      showSaveFilePicker?: (opts: {
        suggestedName?: string;
        types?: Array<{description: string; accept: Record<string, string[]>}>;
      }) => Promise<FileSystemFileHandle>;
    }
  ).showSaveFilePicker;

  if (typeof showSaveFilePicker === 'function') {
    try {
      const ext = suggestedName.includes('.') ? `.${suggestedName.split('.').pop()}` : '';
      const resolvedMime = mimeType || blob.type || 'application/octet-stream';
      const handle = await showSaveFilePicker({
        suggestedName,
        types: ext
          ? [{description: 'Processed Media File', accept: {[resolvedMime]: [ext]}}]
          : undefined,
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return {
        savedViaPicker: true,
        message: `تم حفظ "${suggestedName}" مباشرة في المسار المختار.`,
      };
    } catch (err) {
      const error = err as DOMException;
      if (error?.name === 'AbortError') {
        return {savedViaPicker: false, message: 'تم إلغاء الحفظ.'};
      }
      // Fall through to standard Blob download on SecurityError / unsupported environments
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = suggestedName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);

  return {
    savedViaPicker: false,
    message: `تم تنزيل "${suggestedName}" إلى مجلد التنزيلات في جهازك.`,
  };
}

export function fileListToEntries(files: FileList | File[], filterFn: (f: File) => boolean): ScannedFileEntry[] {
  const list = Array.from(files);
  return list.filter(filterFn).map((file) => {
    const rel =
      (file as File & {webkitRelativePath?: string}).webkitRelativePath || file.name;
    return {
      id: `${rel}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
      file,
      relativePath: rel,
    };
  });
}
