import type { ProcessingOp, WindowFunctionType } from '../types/workbench';

export interface SignalSummaryStats {
  count: number;
  validCount: number;
  missingCount: number;
  min: number;
  max: number;
  mean: number;
  std: number;
  median: number;
  p5: number;
  p95: number;
  rms: number;
  peakToPeak: number;
  crestFactor: number;
  skewness: number;
  kurtosis: number;
  zeroCrossingRate: number;
  dominantFrequencyHz: number | null;
  spectralEntropy: number | null;
}

export interface SpectrumResult {
  frequencies: number[];
  magnitudes: number[];
  psd: number[];
  dominantFreqHz: number;
  peakMagnitude: number;
  fftSize: number;
  nyquistHz: number;
}

export function cleanNumeric(values: Array<number | null | undefined>): number[] {
  const out: number[] = [];
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
  }
  return out;
}

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (base + 1 < sorted.length) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return quantile(sorted, 0.5);
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

export function stdDev(values: number[], avg?: number): number {
  if (values.length < 2) return 0;
  const m = avg ?? mean(values);
  let acc = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - m;
    acc += d * d;
  }
  return Math.sqrt(acc / values.length);
}

export function linearInterpolate(values: Array<number | null>): number[] {
  const n = values.length;
  if (n === 0) return [];
  const out = new Array<number>(n);
  let firstValid = -1;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v)) {
      firstValid = i;
      break;
    }
  }
  if (firstValid === -1) return out.fill(0);

  // Forward-fill leading nulls
  for (let i = 0; i <= firstValid; i++) {
    out[i] = values[firstValid] as number;
  }

  let prevIdx = firstValid;
  for (let i = firstValid + 1; i < n; i++) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[i] = v;
      if (i - prevIdx > 1) {
        const y0 = out[prevIdx];
        const y1 = v;
        const span = i - prevIdx;
        for (let k = 1; k < span; k++) {
          out[prevIdx + k] = y0 + (y1 - y0) * (k / span);
        }
      }
      prevIdx = i;
    }
  }

  // Backward-fill trailing nulls
  for (let i = prevIdx + 1; i < n; i++) {
    out[i] = out[prevIdx];
  }
  return out;
}

export function resampleSeries(
  timestamps: number[],
  values: number[],
  targetStepFactor = 1
): { timestamps: number[]; values: number[] } {
  const n = Math.min(timestamps.length, values.length);
  if (n < 2) return { timestamps: timestamps.slice(0, n), values: values.slice(0, n) };
  const clampedFactor = Math.max(0.25, Math.min(4, targetStepFactor));
  const outLen = Math.max(2, Math.round(n * clampedFactor));
  const tStart = timestamps[0];
  const tEnd = timestamps[n - 1];
  const dt = (tEnd - tStart) / (outLen - 1);

  const outT = new Array<number>(outLen);
  const outV = new Array<number>(outLen);
  let cursor = 0;
  for (let i = 0; i < outLen; i++) {
    const t = tStart + i * dt;
    outT[i] = t;
    while (cursor < n - 2 && timestamps[cursor + 1] < t) cursor++;
    const t0 = timestamps[cursor];
    const t1 = timestamps[cursor + 1];
    const ratio = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
    outV[i] = values[cursor] + (values[cursor + 1] - values[cursor]) * Math.max(0, Math.min(1, ratio));
  }
  return { timestamps: outT, values: outV };
}

export function normalizeMinMax(values: number[]): number[] {
  if (values.length === 0) return [];
  let minV = Infinity;
  let maxV = -Infinity;
  for (const v of values) {
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const range = maxV - minV;
  if (range === 0) return values.map(() => 0);
  return values.map((v) => (v - minV) / range);
}

export function standardizeZ(values: number[]): number[] {
  if (values.length === 0) return [];
  const m = mean(values);
  const s = stdDev(values, m);
  if (s === 0) return values.map(() => 0);
  return values.map((v) => (v - m) / s);
}

export function movingAverage(values: number[], windowSize: number): number[] {
  const n = values.length;
  const w = Math.max(1, Math.min(n || 1, Math.floor(windowSize)));
  if (n === 0 || w <= 1) return [...values];
  const half = Math.floor(w / 2);
  const prefix = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + values[i];
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - half);
    const end = Math.min(n, start + w);
    const adjStart = Math.max(0, end - w);
    out[i] = (prefix[end] - prefix[adjStart]) / Math.max(1, end - adjStart);
  }
  return out;
}

export function exponentialSmoothing(values: number[], alpha = 0.25): number[] {
  if (values.length === 0) return [];
  const a = Math.max(0.01, Math.min(1, alpha));
  const out = new Array<number>(values.length);
  out[0] = values[0];
  for (let i = 1; i < values.length; i++) {
    out[i] = a * values[i] + (1 - a) * out[i - 1];
  }
  return out;
}

export function medianFilter(values: number[], windowSize: number): number[] {
  const n = values.length;
  const w = Math.max(1, Math.floor(windowSize));
  if (n === 0 || w <= 1) return [...values];
  const oddW = w % 2 === 0 ? w + 1 : w;
  const half = Math.floor(oddW / 2);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const buf: number[] = [];
    for (let k = -half; k <= half; k++) {
      const idx = Math.max(0, Math.min(n - 1, i + k));
      buf.push(values[idx]);
    }
    buf.sort((a, b) => a - b);
    out[i] = buf[Math.floor(buf.length / 2)];
  }
  return out;
}

export function detrendLinear(values: number[]): number[] {
  const n = values.length;
  if (n < 2) return [...values];
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += values[i];
    sumXY += i * values[i];
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return values.map((v) => v - sumY / n);
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return values.map((v, i) => v - (slope * i + intercept));
}

export function rollingStats(
  values: number[],
  windowSize: number
): { mean: number[]; std: number[]; upper: number[]; lower: number[] } {
  const n = values.length;
  const w = Math.max(2, Math.min(n || 2, Math.floor(windowSize)));
  const rMean = new Array<number>(n);
  const rStd = new Array<number>(n);
  const upper = new Array<number>(n);
  const lower = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - w + 1);
    const slice = values.slice(start, i + 1);
    const m = mean(slice);
    const s = stdDev(slice, m);
    rMean[i] = m;
    rStd[i] = s;
    upper[i] = m + 2 * s;
    lower[i] = m - 2 * s;
  }
  return { mean: rMean, std: rStd, upper, lower };
}

export function applyWindow(values: number[], type: WindowFunctionType): number[] {
  const n = values.length;
  if (n < 2 || type === 'none') return [...values];
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const ratio = (2 * Math.PI * i) / (n - 1);
    let w = 1;
    if (type === 'hanning') {
      w = 0.5 * (1 - Math.cos(ratio));
    } else if (type === 'hamming') {
      w = 0.54 - 0.46 * Math.cos(ratio);
    } else if (type === 'blackman') {
      w = 0.42 - 0.5 * Math.cos(ratio) + 0.08 * Math.cos(2 * ratio);
    }
    out[i] = values[i] * w;
  }
  return out;
}

/** Iterative Cooley-Tukey Radix-2 FFT */
function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenR = Math.cos(ang);
    const wlenI = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wR = 1;
      let wI = 0;
      const half = len >> 1;
      for (let k = 0; k < half; k++) {
        const uR = re[i + k];
        const uI = im[i + k];
        const vR = re[i + k + half] * wR - im[i + k + half] * wI;
        const vI = re[i + k + half] * wI + im[i + k + half] * wR;
        re[i + k] = uR + vR;
        im[i + k] = uI + vI;
        re[i + k + half] = uR - vR;
        im[i + k + half] = uI - vI;
        const nextR = wR * wlenR - wI * wlenI;
        wI = wR * wlenI + wI * wlenR;
        wR = nextR;
      }
    }
  }
}

export function computeFFT(
  values: number[],
  sampleRateHz: number,
  windowType: WindowFunctionType = 'hanning',
  removeDC = true
): SpectrumResult {
  const n = values.length;
  if (n < 4 || sampleRateHz <= 0) {
    return {
      frequencies: [],
      magnitudes: [],
      psd: [],
      dominantFreqHz: 0,
      peakMagnitude: 0,
      fftSize: 0,
      nyquistHz: sampleRateHz / 2,
    };
  }
  const centered = removeDC ? (() => {
    const m = mean(values);
    return values.map((v) => v - m);
  })() : [...values];

  const windowed = applyWindow(centered, windowType);
  let fftSize = 1;
  while (fftSize < n) fftSize <<= 1;
  if (fftSize > 4096) fftSize = 4096;

  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  const copyLen = Math.min(windowed.length, fftSize);
  for (let i = 0; i < copyLen; i++) re[i] = windowed[i];

  fftRadix2(re, im);

  const half = fftSize >> 1;
  const frequencies: number[] = [];
  const magnitudes: number[] = [];
  const psd: number[] = [];
  let dominantFreqHz = 0;
  let peakMagnitude = 0;

  for (let k = 1; k < half; k++) {
    const freq = (k * sampleRateHz) / fftSize;
    const mag = (2 * Math.hypot(re[k], im[k])) / copyLen;
    const p = (mag * mag) / (sampleRateHz / fftSize + 1e-12);
    frequencies.push(freq);
    magnitudes.push(mag);
    psd.push(p);
    if (mag > peakMagnitude) {
      peakMagnitude = mag;
      dominantFreqHz = freq;
    }
  }

  return {
    frequencies,
    magnitudes,
    psd,
    dominantFreqHz,
    peakMagnitude,
    fftSize,
    nyquistHz: sampleRateHz / 2,
  };
}

export function spectralEntropy(magnitudes: number[]): number {
  if (magnitudes.length === 0) return 0;
  const power = magnitudes.map((m) => m * m);
  const total = power.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  let h = 0;
  for (const p of power) {
    const prob = p / total;
    if (prob > 1e-12) h -= prob * Math.log2(prob);
  }
  return h / Math.log2(magnitudes.length);
}

export function computeSummaryStats(
  rawValues: Array<number | null>,
  sampleRateHz?: number
): SignalSummaryStats {
  const valid = cleanNumeric(rawValues);
  const n = rawValues.length;
  if (valid.length === 0) {
    return {
      count: n,
      validCount: 0,
      missingCount: n,
      min: 0,
      max: 0,
      mean: 0,
      std: 0,
      median: 0,
      p5: 0,
      p95: 0,
      rms: 0,
      peakToPeak: 0,
      crestFactor: 0,
      skewness: 0,
      kurtosis: 0,
      zeroCrossingRate: 0,
      dominantFrequencyHz: null,
      spectralEntropy: null,
    };
  }
  const sorted = [...valid].sort((a, b) => a - b);
  const avg = mean(valid);
  const sd = stdDev(valid, avg);
  let sumSq = 0;
  let m3 = 0;
  let m4 = 0;
  let peakAbs = 0;
  let zc = 0;
  for (let i = 0; i < valid.length; i++) {
    const v = valid[i];
    sumSq += v * v;
    const absV = Math.abs(v);
    if (absV > peakAbs) peakAbs = absV;
    const d = v - avg;
    m3 += d * d * d;
    m4 += d * d * d * d;
    if (i > 0 && (valid[i] - avg) * (valid[i - 1] - avg) < 0) zc++;
  }
  const rms = Math.sqrt(sumSq / valid.length);
  const skewness = sd > 1e-12 ? m3 / valid.length / (sd * sd * sd) : 0;
  const kurtosis = sd > 1e-12 ? m4 / valid.length / (sd * sd * sd * sd) : 0;

  let domFreq: number | null = null;
  let specEnt: number | null = null;
  if (sampleRateHz && sampleRateHz > 0 && valid.length >= 16) {
    const interp = linearInterpolate(rawValues);
    const spec = computeFFT(interp, sampleRateHz, 'hanning', true);
    domFreq = spec.dominantFreqHz;
    specEnt = spectralEntropy(spec.magnitudes);
  }

  return {
    count: n,
    validCount: valid.length,
    missingCount: n - valid.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean: avg,
    std: sd,
    median: quantile(sorted, 0.5),
    p5: quantile(sorted, 0.05),
    p95: quantile(sorted, 0.95),
    rms,
    peakToPeak: sorted[sorted.length - 1] - sorted[0],
    crestFactor: rms > 1e-12 ? peakAbs / rms : 0,
    skewness,
    kurtosis,
    zeroCrossingRate: valid.length > 1 ? zc / (valid.length - 1) : 0,
    dominantFrequencyHz: domFreq,
    spectralEntropy: specEnt,
  };
}

export interface SpectrogramResult {
  times: string[];
  frequencies: string[];
  matrix: Array<[number, number, number]>; // [timeIdx, freqIdx, magnitude]
  minMag: number;
  maxMag: number;
  windowSize: number;
  hopSize: number;
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designBiquad(
  type: 'lowpass' | 'highpass',
  cutoffHz: number,
  sampleRateHz: number,
  q = 0.7071067811865476
): BiquadCoeffs {
  const nyq = Math.max(0.01, sampleRateHz * 0.5);
  const fc = Math.max(0.005 * nyq, Math.min(0.95 * nyq, cutoffHz));
  const w0 = (2 * Math.PI * fc) / sampleRateHz;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = sinW / (2 * q);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  if (type === 'lowpass') {
    b0 = (1 - cosW) / 2;
    b1 = 1 - cosW;
    b2 = (1 - cosW) / 2;
  } else {
    b0 = (1 + cosW) / 2;
    b1 = -(1 + cosW);
    b2 = (1 + cosW) / 2;
  }
  const a0 = 1 + alpha;
  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha) / a0,
  };
}

function runBiquad(values: number[], c: BiquadCoeffs): number[] {
  const n = values.length;
  const out = new Array<number>(n);
  let x1 = values[0] ?? 0;
  let x2 = x1;
  let y1 = x1;
  let y2 = x1;
  for (let i = 0; i < n; i++) {
    const x0 = values[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = Number.isFinite(y0) ? y0 : x0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = out[i];
  }
  return out;
}

/** Zero-phase forward-backward 2nd-order Butterworth lowpass filter */
export function butterworthLowpass(values: number[], cutoffHz: number, sampleRateHz: number): number[] {
  if (values.length < 4 || sampleRateHz <= 0) return [...values];
  const coeffs = designBiquad('lowpass', cutoffHz, sampleRateHz);
  const fwd = runBiquad(values, coeffs);
  fwd.reverse();
  const bwd = runBiquad(fwd, coeffs);
  bwd.reverse();
  return bwd;
}

/** Zero-phase forward-backward 2nd-order Butterworth highpass filter */
export function butterworthHighpass(values: number[], cutoffHz: number, sampleRateHz: number): number[] {
  if (values.length < 4 || sampleRateHz <= 0) return [...values];
  const coeffs = designBiquad('highpass', cutoffHz, sampleRateHz);
  const meanVal = mean(values);
  const centered = values.map((v) => v - meanVal);
  const fwd = runBiquad(centered, coeffs);
  fwd.reverse();
  const bwd = runBiquad(fwd, coeffs);
  bwd.reverse();
  return bwd;
}

/** Zero-phase cascade bandpass filter (highpass lowCutHz + lowpass highCutHz) */
export function butterworthBandpass(
  values: number[],
  lowCutHz: number,
  highCutHz: number,
  sampleRateHz: number
): number[] {
  if (values.length < 4 || sampleRateHz <= 0) return [...values];
  const nyq = sampleRateHz * 0.5;
  const lo = Math.max(0.01, Math.min(nyq * 0.85, Math.min(lowCutHz, highCutHz)));
  const hi = Math.max(lo + 0.05, Math.min(nyq * 0.95, Math.max(lowCutHz, highCutHz)));
  return butterworthLowpass(butterworthHighpass(values, lo, sampleRateHz), hi, sampleRateHz);
}

/** Short-Time Fourier Transform (STFT) magnitude spectrogram for heatmap waterfall */
export function computeSpectrogram(
  rawValues: Array<number | null>,
  sampleRateHz: number,
  windowSize = 64,
  hopSize = 16,
  windowType: WindowFunctionType = 'hanning'
): SpectrogramResult {
  const values = linearInterpolate(rawValues);
  const n = values.length;
  // Clamp windowSize to nearest power of 2 <= 128 for fast smooth rendering
  let win = 16;
  while (win * 2 <= windowSize && win < 128) win *= 2;
  if (win > n) win = Math.max(16, 1 << Math.floor(Math.log2(Math.max(16, n))));
  const hop = Math.max(4, Math.min(win, Math.floor(hopSize)));
  if (n < 16 || sampleRateHz <= 0) {
    return { times: [], frequencies: [], matrix: [], minMag: 0, maxMag: 0, windowSize: win, hopSize: hop };
  }

  const times: string[] = [];
  const freqBins = Math.min(32, win >> 1);
  const binStep = Math.max(1, Math.floor((win >> 1) / freqBins));
  const frequencies: string[] = [];
  for (let b = 0; b < freqBins; b++) {
    const k = b * binStep + 1;
    const hz = (k * sampleRateHz) / win;
    frequencies.push(hz.toFixed(2));
  }

  const matrix: Array<[number, number, number]> = [];
  let minMag = Infinity;
  let maxMag = 0;
  let frameIdx = 0;

  for (let start = 0; start + win <= n; start += hop) {
    const slice = values.slice(start, start + win);
    const spec = computeFFT(slice, sampleRateHz, windowType, true);
    const tSec = ((start + win / 2) / sampleRateHz).toFixed(1);
    times.push(`${tSec}s`);
    for (let b = 0; b < freqBins; b++) {
      const idx = Math.min(spec.magnitudes.length - 1, b * binStep);
      const val = Number((spec.magnitudes[idx] ?? 0).toFixed(4));
      if (val < minMag) minMag = val;
      if (val > maxMag) maxMag = val;
      matrix.push([frameIdx, b, val]);
    }
    frameIdx++;
  }

  return {
    times,
    frequencies,
    matrix,
    minMag: Number.isFinite(minMag) ? minMag : 0,
    maxMag,
    windowSize: win,
    hopSize: hop,
  };
}

export function applyProcessingOp(
  values: Array<number | null>,
  op: ProcessingOp,
  windowSize = 11,
  alpha = 0.25,
  sampleRateHz = 10,
  lowCutHz = 0.4,
  highCutHz = 3.0
): number[] {
  const interp = linearInterpolate(values);
  switch (op) {
    case 'raw':
    case 'interpolate':
      return interp;
    case 'resample':
      return resampleSeries(
        interp.map((_, i) => i),
        interp,
        1
      ).values;
    case 'normalize':
      return normalizeMinMax(interp);
    case 'standardize':
      return standardizeZ(interp);
    case 'moving_average':
      return movingAverage(interp, windowSize);
    case 'ema':
      return exponentialSmoothing(interp, alpha);
    case 'median_filter':
      return medianFilter(interp, windowSize);
    case 'detrend':
      return detrendLinear(interp);
    case 'lowpass':
      return butterworthLowpass(interp, highCutHz, sampleRateHz);
    case 'highpass':
      return butterworthHighpass(interp, lowCutHz, sampleRateHz);
    case 'bandpass':
      return butterworthBandpass(interp, lowCutHz, highCutHz, sampleRateHz);
    case 'rolling_std':
      return rollingStats(interp, windowSize).std;
    default:
      return interp;
  }
}
