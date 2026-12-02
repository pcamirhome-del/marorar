export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const value = bytes / Math.pow(k, i);
  return `${value.toFixed(i === 0 ? 0 : decimals)} ${sizes[i]}`;
}

export function formatSavedRatio(originalBytes: number, compressedBytes: number): {
  savedBytes: number;
  savedPercent: number;
  isSmaller: boolean;
} {
  if (originalBytes <= 0) {
    return {savedBytes: 0, savedPercent: 0, isSmaller: false};
  }
  const savedBytes = originalBytes - compressedBytes;
  const savedPercent = (savedBytes / originalBytes) * 100;
  return {
    savedBytes,
    savedPercent,
    isSmaller: savedBytes > 0,
  };
}

export function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(idx + 1).toLowerCase() : '';
}
