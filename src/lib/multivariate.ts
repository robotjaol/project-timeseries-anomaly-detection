import { mean } from './dsp';

export function pearsonCorrelation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let num = 0;
  let da2 = 0;
  let db2 = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma;
    const db = b[i] - mb;
    num += da * db;
    da2 += da * da;
    db2 += db * db;
  }
  const denom = Math.sqrt(da2 * db2);
  return denom > 1e-12 ? num / denom : 0;
}

export function covariance(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += (a[i] - ma) * (b[i] - mb);
  }
  return acc / n;
}

export function correlationMatrix(seriesMap: Record<string, number[]>, keys: string[]): number[][] {
  return keys.map((ki) =>
    keys.map((kj) => (ki === kj ? 1 : pearsonCorrelation(seriesMap[ki] ?? [], seriesMap[kj] ?? [])))
  );
}

export function covarianceMatrix(seriesMap: Record<string, number[]>, keys: string[]): number[][] {
  return keys.map((ki) =>
    keys.map((kj) => covariance(seriesMap[ki] ?? [], seriesMap[kj] ?? []))
  );
}

export function rollingCorrelation(a: number[], b: number[], windowSize: number): Array<number | null> {
  const n = Math.min(a.length, b.length);
  const w = Math.max(4, Math.min(n, Math.floor(windowSize)));
  const out = new Array<number | null>(n).fill(null);
  for (let i = w - 1; i < n; i++) {
    out[i] = pearsonCorrelation(a.slice(i - w + 1, i + 1), b.slice(i - w + 1, i + 1));
  }
  return out;
}

export function crossCorrelationLags(
  a: number[],
  b: number[],
  maxLag = 40
): { lags: number[]; values: number[]; peakLag: number; peakCorr: number } {
  const n = Math.min(a.length, b.length);
  const clampedLag = Math.max(1, Math.min(Math.floor(n / 3), Math.floor(maxLag)));
  const lags: number[] = [];
  const values: number[] = [];
  let peakLag = 0;
  let peakCorr = 0;

  for (let lag = -clampedLag; lag <= clampedLag; lag++) {
    const segA: number[] = [];
    const segB: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = i + lag;
      if (j >= 0 && j < n) {
        segA.push(a[i]);
        segB.push(b[j]);
      }
    }
    const r = pearsonCorrelation(segA, segB);
    lags.push(lag);
    values.push(Number(r.toFixed(4)));
    if (Math.abs(r) > Math.abs(peakCorr)) {
      peakCorr = r;
      peakLag = lag;
    }
  }
  return { lags, values, peakLag, peakCorr };
}
