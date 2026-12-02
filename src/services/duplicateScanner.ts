import type {ScannedFileEntry} from '@/src/utils/fileSystem';
import type {
  WorkerImageFingerprint,
  WorkerOutboundMessage,
} from '@/src/workers/duplicateWorker';

export interface AnalyzedImageItem {
  entry: ScannedFileEntry;
  previewUrl: string;
  sha256: string;
  dhashHex: string;
  width: number;
  height: number;
  sharpness: number;
  qualityScore: number;
  similarityPercent: number;
  matchType: 'exact' | 'visual';
  isBest: boolean;
}

export interface DuplicateGroup {
  groupId: string;
  matchType: 'exact' | 'visual';
  similarityPercent: number;
  items: AnalyzedImageItem[];
}

export interface ScanProgress {
  processed: number;
  total: number;
  fileName: string;
}

export function hammingDistance64(hexA: string, hexB: string): number {
  if (!hexA || !hexB) return 64;
  let xor = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
  let dist = 0;
  while (xor > 0n) {
    dist += Number(xor & 1n);
    xor >>= 1n;
  }
  return dist;
}

function computeQualityScore(fp: WorkerImageFingerprint): number {
  const pixels = fp.width * fp.height;
  // Prioritize higher resolution, then larger file size (less lossy compression), then sharpness
  return pixels * 10 + fp.size * 0.01 + fp.sharpness * 0.5;
}

export function runDuplicateScanWorker(
  entries: ScannedFileEntry[],
  similarityThresholdPercent: number,
  onProgress: (progress: ScanProgress) => void
): Promise<{
  groups: DuplicateGroup[];
  scannedCount: number;
  failedCount: number;
}> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('../workers/duplicateWorker.ts', import.meta.url),
      {type: 'module'}
    );

    const entryMap = new Map<string, ScannedFileEntry>();
    for (const e of entries) {
      entryMap.set(e.id, e);
    }

    worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress({
          processed: msg.processed,
          total: msg.total,
          fileName: msg.fileName,
        });
      } else if (msg.type === 'complete') {
        worker.terminate();
        const valid = msg.results.filter((r) => !r.error && r.sha256 && r.dhashHex);
        const failedCount = msg.results.length - valid.length;
        const groups = groupDuplicates(valid, entryMap, similarityThresholdPercent);
        resolve({
          groups,
          scannedCount: msg.results.length,
          failedCount,
        });
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'حدث خطأ داخل عامل الفحص (Web Worker).'));
    };

    worker.postMessage({
      items: entries.map((e) => ({id: e.id, file: e.file})),
    });
  });
}

function groupDuplicates(
  fingerprints: WorkerImageFingerprint[],
  entryMap: Map<string, ScannedFileEntry>,
  similarityThresholdPercent: number
): DuplicateGroup[] {
  const maxHamming = Math.max(
    0,
    Math.floor(((100 - similarityThresholdPercent) / 100) * 64)
  );

  // Disjoint Set Union (Union-Find) for transitive grouping
  const n = fingerprints.length;
  const parent = Array.from({length: n}, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Pass 1: Exact SHA-256 bucketing (O(n))
  const shaBuckets = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const list = shaBuckets.get(fingerprints[i].sha256) ?? [];
    list.push(i);
    shaBuckets.set(fingerprints[i].sha256, list);
  }
  for (const indices of shaBuckets.values()) {
    for (let k = 1; k < indices.length; k++) {
      union(indices[0], indices[k]);
    }
  }

  // Pass 2: Perceptual dHash Hamming distance comparison
  if (maxHamming > 0) {
    for (let i = 0; i < n; i++) {
      const a = fingerprints[i];
      const ratioA = a.height > 0 ? a.width / a.height : 1;
      for (let j = i + 1; j < n; j++) {
        if (find(i) === find(j)) continue;
        const b = fingerprints[j];
        const ratioB = b.height > 0 ? b.width / b.height : 1;
        // Aspect ratio guard to avoid false positives between portrait/landscape
        if (Math.max(ratioA / ratioB, ratioB / ratioA) > 1.35) continue;

        const dist = hammingDistance64(a.dhashHex, b.dhashHex);
        if (dist <= maxHamming) {
          union(i, j);
        }
      }
    }
  }

  // Collect clusters with >= 2 items
  const clusters = new Map<number, WorkerImageFingerprint[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = clusters.get(root) ?? [];
    list.push(fingerprints[i]);
    clusters.set(root, list);
  }

  const groups: DuplicateGroup[] = [];
  for (const members of clusters.values()) {
    if (members.length < 2) continue;

    // Determine best quality item
    const scored = members.map((fp) => ({
      fp,
      score: computeQualityScore(fp),
    }));
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0].fp;
    const allExact = members.every((m) => m.sha256 === best.sha256);

    const items: AnalyzedImageItem[] = scored.map(({fp, score}, index) => {
      const entry = entryMap.get(fp.id)!;
      const isExact = fp.sha256 === best.sha256;
      const sim = isExact
        ? 100
        : Math.round(((64 - hammingDistance64(fp.dhashHex, best.dhashHex)) / 64) * 100);
      return {
        entry,
        previewUrl: URL.createObjectURL(entry.file),
        sha256: fp.sha256,
        dhashHex: fp.dhashHex,
        width: fp.width,
        height: fp.height,
        sharpness: fp.sharpness,
        qualityScore: score,
        similarityPercent: sim,
        matchType: isExact ? 'exact' : 'visual',
        isBest: index === 0,
      };
    });

    const minSim = Math.min(...items.map((x) => x.similarityPercent));
    groups.push({
      groupId: best.sha256.slice(0, 12) + '-' + items.length,
      matchType: allExact ? 'exact' : 'visual',
      similarityPercent: minSim,
      items,
    });
  }

  // Sort exact groups first, then largest potential space savings
  groups.sort((a, b) => {
    if (a.matchType !== b.matchType) return a.matchType === 'exact' ? -1 : 1;
    const sizeA = a.items.slice(1).reduce((s, x) => s + x.entry.file.size, 0);
    const sizeB = b.items.slice(1).reduce((s, x) => s + x.entry.file.size, 0);
    return sizeB - sizeA;
  });

  return groups;
}
