import test from 'node:test';
import assert from 'node:assert/strict';
import {
  butterworthBandpass,
  butterworthHighpass,
  butterworthLowpass,
  computeFFT,
  computeSpectrogram,
  computeSummaryStats,
  detrendLinear,
  linearInterpolate,
  medianFilter,
  movingAverage,
  normalizeMinMax,
  standardizeZ,
} from './dsp';
import { evaluateAgainstGroundTruth, runAnomalyDetector } from './anomaly';
import { crossCorrelationLags, pearsonCorrelation } from './multivariate';
import { analyzeDataQuality, parseCsvToDataset } from './quality';
import { autoLayoutPipeline, executePipeline, PIPELINE_PRESETS, validatePipeline } from './pipeline';
import { buildIndustrialMotorDataset, createInitialPipelines, DEFAULT_DETECTOR_PARAMS } from './datasets';

test('linearInterpolate fills interior, leading, and trailing nulls', () => {
  const out = linearInterpolate([null, 2, null, null, 8, null]);
  assert.deepEqual(out, [2, 2, 4, 6, 8, 8]);
});

test('normalizeMinMax and standardizeZ produce expected ranges and moments', () => {
  const norm = normalizeMinMax([10, 20, 30]);
  assert.deepEqual(norm, [0, 0.5, 1]);

  const z = standardizeZ([2, 4, 4, 4, 5, 5, 7, 9]);
  const avg = z.reduce((a, b) => a + b, 0) / z.length;
  const variance = z.reduce((a, b) => a + (b - avg) ** 2, 0) / z.length;
  assert.ok(Math.abs(avg) < 1e-9);
  assert.ok(Math.abs(variance - 1) < 1e-9);
});

test('medianFilter suppresses isolated impulse spike', () => {
  const out = medianFilter([1, 1, 1, 50, 1, 1, 1], 3);
  assert.equal(out[3], 1);
});

test('movingAverage smooths step series and detrendLinear removes linear ramp', () => {
  const ma = movingAverage([0, 0, 10, 10, 10], 3);
  assert.ok(ma[2] > 5 && ma[2] < 8);
  const ramp = [5, 7, 9, 11, 13];
  const dt = detrendLinear(ramp);
  assert.ok(dt.every((v) => Math.abs(v) < 1e-9));
});

test('computeFFT detects known sine wave frequency accurately', () => {
  const fs = 100;
  const targetHz = 12.5;
  const signal = Array.from({ length: 256 }, (_, i) => Math.sin((2 * Math.PI * targetHz * i) / fs));
  const spec = computeFFT(signal, fs, 'hanning', true);
  assert.ok(Math.abs(spec.dominantFreqHz - targetHz) < 0.8, `Expected ~12.5 Hz, got ${spec.dominantFreqHz}`);
});

test('computeSummaryStats calculates valid rms and missing count', () => {
  const stats = computeSummaryStats([1, null, 3, 5], 10);
  assert.equal(stats.missingCount, 1);
  assert.equal(stats.validCount, 3);
  assert.equal(stats.mean, 3);
});

test('runAnomalyDetector flags injected spikes across statistical and approximation methods', () => {
  const ds = buildIndustrialMotorDataset();
  for (const method of ['zscore', 'rolling_zscore', 'iqr', 'isolation_forest', 'reconstruction_error'] as const) {
    const out = runAnomalyDetector(
      ds.id,
      ds.timestamps,
      ds.data.vibration_rms,
      { ...DEFAULT_DETECTOR_PARAMS, method },
      'mm/s'
    );
    assert.ok(out.events.length > 0, `Method ${method} should detect anomalies`);
    assert.equal(out.scores.length, ds.timestamps.length);
  }
});

test('evaluateAgainstGroundTruth returns perfect metrics on identical mask', () => {
  const flags = [false, true, true, false, false];
  const gt = [{ id: 'g1', startIndex: 1, endIndex: 2, channel: 'ch', kind: 'point' as const, label: 'spike' }];
  const m = evaluateAgainstGroundTruth(flags, gt, 'ch', 10);
  assert.equal(m.precision, 1);
  assert.equal(m.recall, 1);
  assert.equal(m.f1, 1);
  assert.equal(m.meanLatencySamples, 0);
});

test('multivariate correlation and cross-correlation recover lag', () => {
  const a = Array.from({ length: 120 }, (_, i) => Math.sin(i * 0.25));
  const b = Array.from({ length: 120 }, (_, i) => Math.sin((i - 4) * 0.25));
  assert.ok(Math.abs(pearsonCorrelation(a, a) - 1) < 1e-9);
  const lagRes = crossCorrelationLags(a, b, 15);
  assert.equal(lagRes.peakLag, 4);
});

test('parseCsvToDataset and analyzeDataQuality detect missing values and duplicates', () => {
  const csv = [
    'timestamp,vib,temp',
    '0,1.2,40',
    '1,1.4,40.5',
    '1,,41.0',
    '2,1.5,41.2',
  ].join('\n');
  const ds = parseCsvToDataset('motor.csv', csv);
  assert.equal(ds.channels.length, 2);
  const q = analyzeDataQuality(ds);
  assert.equal(q.duplicateTimestampCount, 1);
  assert.equal(q.totalMissingValues, 1);
});

test('pipeline validation catches incompatible edges and executes valid DAG', () => {
  const ds = buildIndustrialMotorDataset();
  const pipe = createInitialPipelines()[0];
  const issues = validatePipeline(pipe, ds);
  assert.equal(issues.filter((i) => i.severity === 'error').length, 0);

  const report = executePipeline(pipe, ds, DEFAULT_DETECTOR_PARAMS);
  assert.equal(report.ok, true);
  assert.ok(report.nodeOrder.length === pipe.nodes.length);

  // Add incompatible edge: FFT (spectrum) -> EMA (timeseries)
  const broken = {
    ...pipe,
    edges: [...pipe.edges, { id: 'bad', source: 'n_fft', target: 'n_ema' }],
  };
  const badIssues = validatePipeline(broken, ds);
  assert.ok(badIssues.some((i) => i.severity === 'error'));
});

test('butterworth lowpass, highpass, and bandpass attenuate out-of-band frequencies', () => {
  const fs = 100;
  const n = 256;
  const low = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 2 * i) / fs));
  const high = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 30 * i) / fs));
  const mix = low.map((v, i) => v + high[i]);

  const lp = butterworthLowpass(mix, 8, fs);
  const lpSpec = computeFFT(lp, fs, 'hanning', true);
  assert.ok(lpSpec.dominantFreqHz < 6, `Lowpass dominant should stay near 2 Hz, got ${lpSpec.dominantFreqHz}`);

  const hp = butterworthHighpass(mix, 15, fs);
  const hpSpec = computeFFT(hp, fs, 'hanning', true);
  assert.ok(hpSpec.dominantFreqHz > 20, `Highpass dominant should stay near 30 Hz, got ${hpSpec.dominantFreqHz}`);

  const bp = butterworthBandpass(mix, 20, 40, fs);
  const bpSpec = computeFFT(bp, fs, 'hanning', true);
  assert.ok(bpSpec.dominantFreqHz > 20 && bpSpec.dominantFreqHz < 40);
});

test('computeSpectrogram generates valid heatmap frames and magnitudes', () => {
  const fs = 20;
  const sig = Array.from({ length: 200 }, (_, i) => Math.sin((2 * Math.PI * 3 * i) / fs));
  const sp = computeSpectrogram(sig, fs, 64, 16, 'hanning');
  assert.ok(sp.times.length > 5);
  assert.ok(sp.frequencies.length > 5);
  assert.ok(sp.matrix.length === sp.times.length * sp.frequencies.length);
  assert.ok(sp.maxMag > sp.minMag);
});

test('mahalanobis detector uses multivariate channel data and scores anomalies', () => {
  const ds = buildIndustrialMotorDataset();
  const out = runAnomalyDetector(
    ds.id,
    ds.timestamps,
    ds.data.vibration_rms,
    { ...DEFAULT_DETECTOR_PARAMS, method: 'mahalanobis', sensitivity: 3.0 },
    'mm/s',
    ds.data
  );
  assert.equal(out.scores.length, ds.timestamps.length);
  assert.ok(out.scores.every((s) => Number.isFinite(s) && s >= 0));
  assert.ok(out.events.length > 0, 'Mahalanobis should detect injected motor faults');
});

test('evaluateAgainstGroundTruth computes event-level precision, recall, F1, and false alarms', () => {
  // Ground truth event [10..15] and [40..45]
  // Predicted flags hit [10..11] (1 TP event), miss [40..45], and raise false alarm [80..82] (1 FA event)
  const flags = new Array<boolean>(100).fill(false);
  flags[10] = true;
  flags[11] = true;
  flags[80] = true;
  flags[81] = true;
  flags[82] = true;
  const gt = [
    { id: 'g1', startIndex: 10, endIndex: 15, channel: 'ch', kind: 'collective' as const, label: 'e1' },
    { id: 'g2', startIndex: 40, endIndex: 45, channel: 'ch', kind: 'collective' as const, label: 'e2' },
  ];
  const m = evaluateAgainstGroundTruth(flags, gt, 'ch', 10);
  assert.equal(m.matchedEventCount, 1);
  assert.equal(m.falseAlarmEvents, 1);
  assert.equal(m.eventPrecision, 0.5);
  assert.equal(m.eventRecall, 0.5);
  assert.equal(m.eventF1, 0.5);
});

test('autoLayoutPipeline arranges preset nodes strictly left-to-right', () => {
  const ds = buildIndustrialMotorDataset();
  const preset = PIPELINE_PRESETS[1].build(ds.id, ds.channels[0].key);
  const scrambled = {
    ...preset,
    nodes: preset.nodes.map((n) => ({ ...n, x: 500, y: 100 })),
  };
  const laid = autoLayoutPipeline(scrambled);
  const byId = new Map(laid.nodes.map((n) => [n.id, n]));
  for (const edge of laid.edges) {
    const src = byId.get(edge.source)!;
    const tgt = byId.get(edge.target)!;
    assert.ok(tgt.x > src.x, `Expected ${edge.target} to sit right of ${edge.source}`);
  }
});
