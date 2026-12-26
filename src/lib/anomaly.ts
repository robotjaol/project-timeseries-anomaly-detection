import type {
  AnomalyEvent,
  AnomalyKind,
  AnomalyPointResult,
  DetectionRunOutput,
  DetectorMethod,
  DetectorParams,
  EvaluationMetrics,
  GroundTruthEvent,
  SeverityLevel,
} from '../types/workbench';
import { linearInterpolate, mean, movingAverage, quantile, rollingStats, stdDev } from './dsp';
import { formatNum, makeId } from './utils';

export const DETECTOR_META: Record<
  DetectorMethod,
  {
    label: string;
    shortLabel: string;
    description: string;
    isApproximation: boolean;
    note: string;
  }
> = {
  threshold: {
    label: 'Static Threshold',
    shortLabel: 'Threshold',
    description: 'Flags samples outside explicit lower/upper engineering limits.',
    isApproximation: false,
    note: 'Exact deterministic boundary check against configured lower/upper bounds.',
  },
  zscore: {
    label: 'Global Z-Score',
    shortLabel: 'Z-Score',
    description: 'Measures global standard deviations from the series mean.',
    isApproximation: false,
    note: 'Exact global parametric z-score computed across the full active window.',
  },
  rolling_zscore: {
    label: 'Rolling Z-Score',
    shortLabel: 'Rolling Z',
    description: 'Adaptive z-score using a trailing moving window baseline.',
    isApproximation: false,
    note: 'Exact trailing-window z-score; captures contextual shifts relative to local regime.',
  },
  iqr: {
    label: 'IQR Fence (Tukey)',
    shortLabel: 'IQR',
    description: 'Robust non-parametric fences using Q1/Q3 interquartile range.',
    isApproximation: false,
    note: 'Exact Tukey quartile fence method; resistant to extreme outlier masking.',
  },
  moving_deviation: {
    label: 'Moving-Window Deviation',
    shortLabel: 'MW Dev',
    description: 'Tracks absolute deviation from smoothed local trend normalized by MAD.',
    isApproximation: false,
    note: 'Robust local deviation score scaled by global median absolute deviation.',
  },
  isolation_forest: {
    label: 'Isolation Forest (2D Feature)',
    shortLabel: 'IsoForest',
    description: 'Random isolation trees on (value, first-difference) feature pairs.',
    isApproximation: true,
    note: 'Lightweight deterministic browser-side iForest over [x_t, Δx_t] (not full multivariate scikit-learn implementation).',
  },
  reconstruction_error: {
    label: 'Reconstruction Error (Lag-Window)',
    shortLabel: 'Recon Err',
    description: 'Approximates sequence autoencoder residuals via local Hankel mean/rank-1 projection.',
    isApproximation: true,
    note: 'Browser-compatible proxy using sliding-window low-rank / smoothed reconstruction residual (no neural weights trained).',
  },
  mahalanobis: {
    label: 'Mahalanobis (Multivariate)',
    shortLabel: 'Mahalanobis',
    description: 'Joint distance across all numeric channels accounting for cross-sensor covariance.',
    isApproximation: false,
    note: 'Exact regularized multivariate Mahalanobis distance computed across all channels simultaneously.',
  },
};

/** Deterministic mulberry32 PRNG for reproducible Isolation Forest runs */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  const h = Math.log(n - 1) + 0.5772156649;
  return 2 * h - (2 * (n - 1)) / n;
}

interface ITreeNode {
  leaf: boolean;
  size?: number;
  feature?: number;
  split?: number;
  left?: ITreeNode;
  right?: ITreeNode;
}

function buildITree(
  data: Array<[number, number]>,
  depth: number,
  maxDepth: number,
  rng: () => number
): ITreeNode {
  if (depth >= maxDepth || data.length <= 2) {
    return { leaf: true, size: data.length };
  }
  const feature = rng() < 0.5 ? 0 : 1;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = data[i][feature];
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  if (maxV - minV < 1e-12) return { leaf: true, size: data.length };
  const split = minV + rng() * (maxV - minV);
  const left: Array<[number, number]> = [];
  const right: Array<[number, number]> = [];
  for (let i = 0; i < data.length; i++) {
    if (data[i][feature] < split) left.push(data[i]);
    else right.push(data[i]);
  }
  return {
    leaf: false,
    feature,
    split,
    left: buildITree(left, depth + 1, maxDepth, rng),
    right: buildITree(right, depth + 1, maxDepth, rng),
  };
}

function pathLength(point: [number, number], node: ITreeNode, depth: number): number {
  if (node.leaf) return depth + cFactor(node.size ?? 1);
  if (point[node.feature!] < node.split!) return pathLength(point, node.left!, depth + 1);
  return pathLength(point, node.right!, depth + 1);
}

function classifyKind(
  runLength: number,
  method: DetectorMethod,
  isLocalShift: boolean,
  minCollectiveLength: number
): AnomalyKind {
  if (runLength >= minCollectiveLength) return 'collective';
  if (method === 'rolling_zscore' || method === 'reconstruction_error' || isLocalShift) {
    return 'contextual';
  }
  return 'point';
}

function computeSeverity(score: number, threshold: number, runLength: number): SeverityLevel {
  const ratio = threshold > 0 ? score / threshold : score;
  if (ratio >= 2.1 || (ratio >= 1.5 && runLength >= 10)) return 'critical';
  if (ratio >= 1.55 || runLength >= 6) return 'high';
  if (ratio >= 1.2) return 'medium';
  return 'low';
}

/** Gauss-Jordan inversion with Tikhonov regularization for small covariance matrices */
function invertMatrix(matrix: number[][]): number[][] {
  const d = matrix.length;
  const aug = matrix.map((row, i) => [
    ...row.map((v, j) => (i === j ? v + 1e-4 : v)),
    ...Array.from({ length: d }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let i = 0; i < d; i++) {
    let pivot = i;
    for (let r = i + 1; r < d; r++) {
      if (Math.abs(aug[r][i]) > Math.abs(aug[pivot][i])) pivot = r;
    }
    if (Math.abs(aug[pivot][i]) < 1e-12) continue;
    [aug[i], aug[pivot]] = [aug[pivot], aug[i]];
    const div = aug[i][i];
    for (let c = 0; c < 2 * d; c++) aug[i][c] /= div;
    for (let r = 0; r < d; r++) {
      if (r === i) continue;
      const factor = aug[r][i];
      for (let c = 0; c < 2 * d; c++) aug[r][c] -= factor * aug[i][c];
    }
  }
  return aug.map((row) => row.slice(d));
}

export function runAnomalyDetector(
  datasetId: string,
  timestamps: number[],
  rawValues: Array<number | null>,
  params: DetectorParams,
  unit = '',
  multiChannelData?: Record<string, Array<number | null>>
): DetectionRunOutput {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const values = linearInterpolate(rawValues);
  const n = values.length;
  const scores = new Array<number>(n).fill(0);
  const flags = new Array<boolean>(n).fill(false);
  const localShiftFlag = new Array<boolean>(n).fill(false);
  let threshold = params.threshold;

  const avg = mean(values);
  const sd = stdDev(values, avg) || 1e-9;
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1 || 1e-9;
  const med = quantile(sorted, 0.5);
  const mad = quantile(
    values.map((v) => Math.abs(v - med)).sort((a, b) => a - b),
    0.5
  ) || sd * 0.6745;

  const meta = DETECTOR_META[params.method];
  const reasons = new Array<string>(n).fill('');

  if (params.method === 'threshold') {
    const lo = params.lowerThreshold;
    const hi = params.upperThreshold;
    threshold = 1;
    for (let i = 0; i < n; i++) {
      const v = values[i];
      if (v > hi) {
        scores[i] = 1 + (v - hi) / Math.max(sd, 1e-6);
        flags[i] = true;
        reasons[i] = `Value ${formatNum(v)} ${unit} exceeds upper limit ${formatNum(hi)} ${unit}.`;
      } else if (v < lo) {
        scores[i] = 1 + (lo - v) / Math.max(sd, 1e-6);
        flags[i] = true;
        reasons[i] = `Value ${formatNum(v)} ${unit} falls below lower limit ${formatNum(lo)} ${unit}.`;
      } else {
        const distHi = (v - hi) / Math.max(sd, 1e-6);
        const distLo = (lo - v) / Math.max(sd, 1e-6);
        scores[i] = Math.max(0, 1 + Math.max(distHi, distLo));
      }
    }
  } else if (params.method === 'zscore') {
    threshold = Math.max(0.5, params.sensitivity);
    for (let i = 0; i < n; i++) {
      const z = Math.abs(values[i] - avg) / sd;
      scores[i] = z;
      flags[i] = z >= threshold;
      if (flags[i]) {
        const dir = values[i] >= avg ? 'above' : 'below';
        reasons[i] = `Global Z-score ${formatNum(z, 2)}σ (${dir} mean ${formatNum(avg)} ${unit}) ≥ ${formatNum(threshold, 2)}σ.`;
      }
    }
  } else if (params.method === 'rolling_zscore') {
    threshold = Math.max(0.5, params.sensitivity);
    const rs = rollingStats(values, params.windowSize);
    for (let i = 0; i < n; i++) {
      // Compare against previous window baseline to avoid absorbing the spike itself
      const refIdx = Math.max(0, i - 1);
      const localMean = rs.mean[refIdx];
      const localStd = Math.max(rs.std[refIdx], sd * 0.12);
      const z = Math.abs(values[i] - localMean) / localStd;
      scores[i] = z;
      flags[i] = i >= 3 && z >= threshold;
      localShiftFlag[i] = Math.abs(values[i] - avg) / sd < threshold * 0.85;
      if (flags[i]) {
        reasons[i] = `Local rolling Z-score ${formatNum(z, 2)}σ vs trailing baseline ${formatNum(localMean)} ± ${formatNum(localStd)} ${unit}.`;
      }
    }
  } else if (params.method === 'iqr') {
    const k = Math.max(0.5, params.sensitivity);
    const lowFence = q1 - k * iqr;
    const highFence = q3 + k * iqr;
    threshold = 1;
    for (let i = 0; i < n; i++) {
      const v = values[i];
      if (v > highFence) {
        scores[i] = 1 + (v - highFence) / iqr;
        flags[i] = true;
        reasons[i] = `Value ${formatNum(v)} ${unit} exceeds Tukey upper fence ${formatNum(highFence)} (k=${formatNum(k, 2)}).`;
      } else if (v < lowFence) {
        scores[i] = 1 + (lowFence - v) / iqr;
        flags[i] = true;
        reasons[i] = `Value ${formatNum(v)} ${unit} below Tukey lower fence ${formatNum(lowFence)} (k=${formatNum(k, 2)}).`;
      } else {
        const edge = Math.max(v - highFence, lowFence - v);
        scores[i] = Math.max(0, 1 + edge / iqr);
      }
    }
  } else if (params.method === 'moving_deviation') {
    const ma = movingAverage(values, params.windowSize);
    threshold = Math.max(0.5, params.sensitivity);
    for (let i = 0; i < n; i++) {
      const dev = Math.abs(values[i] - ma[i]) / Math.max(mad * 1.4826, 1e-9);
      scores[i] = dev;
      flags[i] = dev >= threshold;
      localShiftFlag[i] = true;
      if (flags[i]) {
        reasons[i] = `Deviation ${formatNum(Math.abs(values[i] - ma[i]))} ${unit} from moving average (${formatNum(dev, 2)}× MAD scale) ≥ ${formatNum(threshold, 2)}.`;
      }
    }
  } else if (params.method === 'isolation_forest') {
    const features: Array<[number, number]> = new Array(n);
    for (let i = 0; i < n; i++) {
      const dx = i > 0 ? values[i] - values[i - 1] : 0;
      features[i] = [(values[i] - avg) / sd, dx / (sd || 1)];
    }
    const rng = mulberry32(20261226);
    const numTrees = Math.max(12, Math.min(80, Math.round(params.numTrees || 32)));
    const subSize = Math.max(16, Math.min(n, Math.round(params.subSampleSize || 128)));
    const maxDepth = Math.ceil(Math.log2(subSize));
    const trees: ITreeNode[] = [];
    for (let t = 0; t < numTrees; t++) {
      const sample: Array<[number, number]> = [];
      for (let s = 0; s < subSize; s++) {
        sample.push(features[Math.floor(rng() * n)]);
      }
      trees.push(buildITree(sample, 0, maxDepth, rng));
    }
    const normC = cFactor(subSize) || 1;
    for (let i = 0; i < n; i++) {
      let totalLen = 0;
      for (let t = 0; t < numTrees; t++) {
        totalLen += pathLength(features[i], trees[t], 0);
      }
      scores[i] = Math.pow(2, -(totalLen / numTrees) / normC);
    }
    const scoreSorted = [...scores].sort((a, b) => a - b);
    const contam = Math.max(0.005, Math.min(0.25, params.contamination));
    threshold = quantile(scoreSorted, 1 - contam);
    for (let i = 0; i < n; i++) {
      flags[i] = scores[i] >= threshold;
      localShiftFlag[i] = Math.abs(features[i][1]) > Math.abs(features[i][0]) * 1.1;
      if (flags[i]) {
        reasons[i] = `Isolation score ${formatNum(scores[i], 3)} ≥ quantile threshold ${formatNum(threshold, 3)} (top ${(contam * 100).toFixed(1)}% contamination).`;
      }
    }
  } else if (params.method === 'reconstruction_error') {
    // Lightweight lag-window smoothing & slope projection reconstruction error proxy
    const w = Math.max(5, Math.min(61, Math.round(params.windowSize || 15)));
    const half = Math.floor(w / 2);
    const recon = new Array<number>(n);
    const rawErr = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let count = 0;
      for (let k = -half; k <= half; k++) {
        if (k === 0) continue; // exclude target point (masked reconstruction)
        const idx = i + k;
        if (idx >= 0 && idx < n) {
          sum += values[idx];
          count++;
        }
      }
      recon[i] = count > 0 ? sum / count : values[i];
      rawErr[i] = Math.abs(values[i] - recon[i]);
    }
    const errMean = mean(rawErr);
    const errStd = stdDev(rawErr, errMean) || 1e-9;
    const errSorted = [...rawErr].sort((a, b) => a - b);
    const contam = Math.max(0.005, Math.min(0.25, params.contamination));
    const dynThresh = Math.max(
      errMean + params.sensitivity * errStd * 0.85,
      quantile(errSorted, 1 - contam)
    );
    threshold = dynThresh / sd;
    for (let i = 0; i < n; i++) {
      scores[i] = rawErr[i] / sd;
      flags[i] = rawErr[i] >= dynThresh;
      localShiftFlag[i] = true;
      if (flags[i]) {
        reasons[i] = `Masked-window reconstruction residual ${formatNum(rawErr[i])} ${unit} (expected ${formatNum(recon[i])} ${unit}, norm err ${formatNum(scores[i], 2)}).`;
      }
    }
  } else if (params.method === 'mahalanobis') {
    const chKeys = multiChannelData ? Object.keys(multiChannelData) : [];
    const cols =
      chKeys.length >= 2
        ? chKeys.map((k) => {
            const interp = linearInterpolate(multiChannelData![k] ?? []);
            const m = mean(interp);
            const s = stdDev(interp, m) || 1;
            return interp.map((v) => (v - m) / s);
          })
        : [
            values.map((v) => (v - avg) / sd),
            values.map((v, i) => (i > 0 ? (v - values[i - 1]) / sd : 0)),
          ];
    const d = cols.length;
    const cov: number[][] = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (let a = 0; a < d; a++) {
      for (let b = a; b < d; b++) {
        let acc = 0;
        for (let i = 0; i < n; i++) acc += cols[a][i] * cols[b][i];
        const v = acc / Math.max(1, n);
        cov[a][b] = v;
        cov[b][a] = v;
      }
    }
    const invCov = invertMatrix(cov);
    for (let i = 0; i < n; i++) {
      const x = cols.map((col) => col[i]);
      let quad = 0;
      for (let a = 0; a < d; a++) {
        let rowSum = 0;
        for (let b = 0; b < d; b++) rowSum += invCov[a][b] * x[b];
        quad += x[a] * rowSum;
      }
      scores[i] = Math.sqrt(Math.max(0, quad));
    }
    threshold = Math.max(1.2, params.sensitivity * (d >= 3 ? 1.1 : 1.0));
    for (let i = 0; i < n; i++) {
      flags[i] = scores[i] >= threshold;
      localShiftFlag[i] = chKeys.length >= 2;
      if (flags[i]) {
        reasons[i] = `Multivariate Mahalanobis distance ${formatNum(scores[i], 2)} across ${d} features ≥ ${formatNum(threshold, 2)}.`;
      }
    }
  }

  // Group contiguous flagged indices (allow small 2-sample gap merge) into anomaly events
  const events: AnomalyEvent[] = [];
  let i = 0;
  while (i < n) {
    if (!flags[i]) {
      i++;
      continue;
    }
    const startIdx = i;
    let endIdx = i;
    let peakScore = scores[i];
    let peakIdx = i;
    let gap = 0;
    let j = i + 1;
    while (j < n && gap <= 2) {
      if (flags[j]) {
        endIdx = j;
        if (scores[j] > peakScore) {
          peakScore = scores[j];
          peakIdx = j;
        }
        gap = 0;
      } else {
        gap++;
      }
      j++;
    }
    const runLen = endIdx - startIdx + 1;
    const kind = classifyKind(
      runLen,
      params.method,
      localShiftFlag[peakIdx],
      Math.max(4, params.minCollectiveLength || 6)
    );
    const severity = computeSeverity(peakScore, threshold, runLen);
    const baseReason = reasons[peakIdx] || `Flagged by ${meta.label} with peak score ${formatNum(peakScore, 3)}.`;
    const kindLabel =
      kind === 'collective'
        ? `Collective sequence (${runLen} samples)`
        : kind === 'contextual'
        ? 'Contextual regime deviation'
        : 'Point excursion';

    events.push({
      id: makeId('evt'),
      datasetId,
      channel: params.channel,
      method: params.method,
      startIndex: startIdx,
      endIndex: endIdx,
      startTimestamp: timestamps[startIdx] ?? 0,
      endTimestamp: timestamps[endIdx] ?? timestamps[startIdx] ?? 0,
      peakValue: values[peakIdx],
      peakScore,
      thresholdUsed: threshold,
      kind,
      severity,
      status: 'open',
      explanation: `${kindLabel}. ${baseReason}`,
    });
    i = endIdx + 1;
  }

  const points: AnomalyPointResult[] = new Array(n);
  for (let idx = 0; idx < n; idx++) {
    points[idx] = {
      index: idx,
      timestamp: timestamps[idx] ?? 0,
      value: values[idx],
      score: scores[idx],
      flagged: flags[idx],
      kind: flags[idx]
        ? localShiftFlag[idx]
          ? 'contextual'
          : 'point'
        : null,
      reason: reasons[idx],
    };
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    method: params.method,
    channel: params.channel,
    scores,
    flags,
    threshold,
    points,
    events,
    executionMs: Math.max(0.1, Number((t1 - t0).toFixed(2))),
    isApproximation: meta.isApproximation,
    algorithmNote: meta.note,
  };
}

export function buildGroundTruthMask(
  length: number,
  groundTruth: GroundTruthEvent[],
  channel?: string
): boolean[] {
  const mask = new Array<boolean>(length).fill(false);
  for (const gt of groundTruth) {
    if (channel && gt.channel !== channel && gt.channel !== '*') continue;
    const s = Math.max(0, gt.startIndex);
    const e = Math.min(length - 1, gt.endIndex);
    for (let i = s; i <= e; i++) mask[i] = true;
  }
  return mask;
}

export function evaluateAgainstGroundTruth(
  flags: boolean[],
  groundTruth: GroundTruthEvent[],
  channel: string,
  sampleRateHz: number
): EvaluationMetrics {
  const n = flags.length;
  const relevantGT = groundTruth.filter((g) => g.channel === channel || g.channel === '*');
  const truth = buildGroundTruthMask(n, relevantGT);

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < n; i++) {
    if (flags[i] && truth[i]) tp++;
    else if (flags[i] && !truth[i]) fp++;
    else if (!flags[i] && truth[i]) fn++;
    else tn++;
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
  const accuracy = n > 0 ? (tp + tn) / n : 0;

  // Detection latency per matched ground-truth event
  const latencies: number[] = [];
  let matchedEventCount = 0;
  for (const gt of relevantGT) {
    const s = Math.max(0, gt.startIndex);
    const e = Math.min(n - 1, gt.endIndex);
    for (let i = s; i <= e; i++) {
      if (flags[i]) {
        latencies.push(i - s);
        matchedEventCount++;
        break;
      }
    }
  }
  const meanLatencySamples = latencies.length > 0 ? mean(latencies) : null;
  const meanLatencySec =
    meanLatencySamples !== null && sampleRateHz > 0 ? meanLatencySamples / sampleRateHz : null;

  // Collect predicted event spans for event-level P/R/F1
  const predEvents: Array<{ start: number; end: number }> = [];
  let pStart = -1;
  for (let i = 0; i < n; i++) {
    if (flags[i] && pStart === -1) {
      pStart = i;
    } else if (!flags[i] && pStart !== -1) {
      predEvents.push({ start: pStart, end: i - 1 });
      pStart = -1;
    }
  }
  if (pStart !== -1) predEvents.push({ start: pStart, end: n - 1 });

  const detectedEventCount = predEvents.length;
  // A predicted event is a true event hit if it overlaps any ground-truth interval
  let hitPredEvents = 0;
  for (const pe of predEvents) {
    const overlaps = relevantGT.some((gt) => pe.start <= gt.endIndex && pe.end >= gt.startIndex);
    if (overlaps) hitPredEvents++;
  }
  const falseAlarmEvents = detectedEventCount - hitPredEvents;
  const eventPrecision = detectedEventCount > 0 ? hitPredEvents / detectedEventCount : 0;
  const eventRecall = relevantGT.length > 0 ? matchedEventCount / relevantGT.length : 0;
  const eventF1 =
    eventPrecision + eventRecall > 0
      ? (2 * eventPrecision * eventRecall) / (eventPrecision + eventRecall)
      : 0;

  return {
    tp,
    fp,
    tn,
    fn,
    precision,
    recall,
    f1,
    fpr,
    accuracy,
    meanLatencySamples,
    meanLatencySec,
    detectedEventCount,
    groundTruthEventCount: relevantGT.length,
    matchedEventCount,
    eventPrecision,
    eventRecall,
    eventF1,
    falseAlarmEvents,
  };
}

export function computeThresholdSweep(
  scores: number[],
  groundTruth: GroundTruthEvent[],
  channel: string,
  sampleRateHz: number,
  steps = 16
): Array<{ threshold: number; precision: number; recall: number; f1: number; fpr: number }> {
  if (scores.length === 0) return [];
  const valid = scores.filter((s) => Number.isFinite(s));
  const minS = Math.min(...valid);
  const maxS = Math.max(...valid);
  const span = maxS - minS || 1;
  const sweep: Array<{ threshold: number; precision: number; recall: number; f1: number; fpr: number }> = [];
  for (let k = 1; k <= steps; k++) {
    const th = minS + (span * k) / (steps + 1);
    const flags = scores.map((s) => s >= th);
    const m = evaluateAgainstGroundTruth(flags, groundTruth, channel, sampleRateHz);
    sweep.push({
      threshold: Number(th.toFixed(3)),
      precision: Number(m.precision.toFixed(4)),
      recall: Number(m.recall.toFixed(4)),
      f1: Number(m.f1.toFixed(4)),
      fpr: Number(m.fpr.toFixed(4)),
    });
  }
  return sweep;
}
