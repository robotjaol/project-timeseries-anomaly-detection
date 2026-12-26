import type {
  AnomalyEvent,
  Dataset,
  DetectorMethod,
  DetectorParams,
  PipelineConfig,
  PipelineNode,
  PipelineNodeKind,
  PortDataType,
  ValidationIssue,
} from '../types/workbench';
import {
  butterworthBandpass,
  butterworthHighpass,
  butterworthLowpass,
  computeFFT,
  detrendLinear,
  exponentialSmoothing,
  linearInterpolate,
  medianFilter,
  movingAverage,
  normalizeMinMax,
  resampleSeries,
  standardizeZ,
} from './dsp';
import { runAnomalyDetector } from './anomaly';

export interface NodeSpec {
  kind: PipelineNodeKind;
  label: string;
  category: 'Source' | 'Preprocess' | 'Filter' | 'Transform' | 'Detection' | 'Output';
  inputType: PortDataType | null;
  outputType: PortDataType | null;
  defaultParams: Record<string, number | string | boolean>;
  description: string;
}

export const PIPELINE_NODE_SPECS: Record<PipelineNodeKind, NodeSpec> = {
  source: {
    kind: 'source',
    label: 'Signal Source',
    category: 'Source',
    inputType: null,
    outputType: 'timeseries',
    defaultParams: { channel: '' },
    description: 'Reads raw time-series samples from the selected dataset channel.',
  },
  interpolate: {
    kind: 'interpolate',
    label: 'Linear Interpolate',
    category: 'Preprocess',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: {},
    description: 'Fills missing/null gaps using piecewise linear interpolation.',
  },
  resample: {
    kind: 'resample',
    label: 'Resample',
    category: 'Preprocess',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: { factor: 1 },
    description: 'Resamples signal to a uniform time grid using the scale factor.',
  },
  detrend: {
    kind: 'detrend',
    label: 'Linear Detrend',
    category: 'Preprocess',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: {},
    description: 'Removes linear drift and DC offset via least-squares fit.',
  },
  normalize: {
    kind: 'normalize',
    label: 'Min-Max Normalize',
    category: 'Preprocess',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: {},
    description: 'Scales signal amplitude to the [0, 1] range.',
  },
  standardize: {
    kind: 'standardize',
    label: 'Z-Standardize',
    category: 'Preprocess',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: {},
    description: 'Centers signal to zero mean and unit standard deviation.',
  },
  moving_average: {
    kind: 'moving_average',
    label: 'Moving Average',
    category: 'Filter',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: { windowSize: 9 },
    description: 'Boxcar low-pass smoothing filter.',
  },
  ema: {
    kind: 'ema',
    label: 'Exponential Smooth',
    category: 'Filter',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: { alpha: 0.25 },
    description: 'First-order recursive exponential moving average.',
  },
  median_filter: {
    kind: 'median_filter',
    label: 'Median Filter',
    category: 'Filter',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: { windowSize: 5 },
    description: 'Rejects narrow impulse spikes while preserving step edges.',
  },
  lowpass: {
    kind: 'lowpass',
    label: 'Lowpass (IIR)',
    category: 'Filter',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: { highCutHz: 2.2 },
    description: 'Zero-phase Butterworth lowpass filter attenuating high-frequency noise.',
  },
  highpass: {
    kind: 'highpass',
    label: 'Highpass (IIR)',
    category: 'Filter',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: { lowCutHz: 0.4 },
    description: 'Zero-phase Butterworth highpass filter removing slow drift.',
  },
  bandpass: {
    kind: 'bandpass',
    label: 'Bandpass (IIR)',
    category: 'Filter',
    inputType: 'timeseries',
    outputType: 'timeseries',
    defaultParams: { lowCutHz: 0.4, highCutHz: 3.2 },
    description: 'Zero-phase cascade bandpass filter isolating target frequency band.',
  },
  fft: {
    kind: 'fft',
    label: 'FFT Spectrum',
    category: 'Transform',
    inputType: 'timeseries',
    outputType: 'spectrum',
    defaultParams: { window: 'hanning' },
    description: 'Computes windowed Radix-2 FFT magnitude spectrum.',
  },
  detector: {
    kind: 'detector',
    label: 'Anomaly Detector',
    category: 'Detection',
    inputType: 'timeseries',
    outputType: 'events',
    defaultParams: { method: 'rolling_zscore', sensitivity: 3.1, windowSize: 32, contamination: 0.03 },
    description: 'Applies configured detection algorithm and outputs anomaly events.',
  },
  sink: {
    kind: 'sink',
    label: 'Alert & Spec Sink',
    category: 'Output',
    inputType: 'events',
    outputType: null,
    defaultParams: { minSeverity: 'low' },
    description: 'Collects flagged events for investigation and deployment spec export.',
  },
};

export interface NodeExecutionResult {
  nodeId: string;
  kind: PipelineNodeKind;
  outputType: PortDataType | null;
  sampleCount: number;
  executionMs: number;
  values?: number[];
  timestamps?: number[];
  spectrum?: { frequencies: number[]; magnitudes: number[]; dominantFreqHz: number };
  events?: AnomalyEvent[];
  scores?: number[];
  flags?: boolean[];
  threshold?: number;
  error?: string;
}

export interface PipelineExecutionReport {
  ok: boolean;
  totalMs: number;
  nodeOrder: string[];
  results: Record<string, NodeExecutionResult>;
  issues: ValidationIssue[];
  finalEvents: AnomalyEvent[];
}

export function validatePipeline(pipeline: PipelineConfig, dataset?: Dataset): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const nodeMap = new Map<string, PipelineNode>(pipeline.nodes.map((n) => [n.id, n]));

  if (pipeline.nodes.length === 0) {
    issues.push({
      id: 'pipe_empty',
      severity: 'error',
      source: 'pipeline',
      message: 'Pipeline has no nodes. Add a Signal Source node to begin.',
    });
    return issues;
  }

  const sources = pipeline.nodes.filter((n) => n.kind === 'source');
  if (sources.length === 0) {
    issues.push({
      id: 'pipe_no_source',
      severity: 'error',
      source: 'pipeline',
      message: 'Pipeline is missing a Signal Source node.',
    });
  }

  // Check each edge for compatibility
  for (const edge of pipeline.edges) {
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (!src || !tgt) {
      issues.push({
        id: `edge_dangling_${edge.id}`,
        severity: 'error',
        source: 'pipeline',
        message: 'Pipeline contains a dangling connection referencing a removed node.',
      });
      continue;
    }
    const srcSpec = PIPELINE_NODE_SPECS[src.kind];
    const tgtSpec = PIPELINE_NODE_SPECS[tgt.kind];
    if (!srcSpec.outputType) {
      issues.push({
        id: `edge_no_out_${edge.id}`,
        severity: 'error',
        source: 'pipeline',
        nodeId: src.id,
        message: `"${src.label}" has no output port and cannot feed "${tgt.label}".`,
      });
    } else if (!tgtSpec.inputType) {
      issues.push({
        id: `edge_no_in_${edge.id}`,
        severity: 'error',
        source: 'pipeline',
        nodeId: tgt.id,
        message: `"${tgt.label}" has no input port and cannot accept data from "${src.label}".`,
      });
    } else if (srcSpec.outputType !== tgtSpec.inputType) {
      issues.push({
        id: `edge_mismatch_${edge.id}`,
        severity: 'error',
        source: 'pipeline',
        nodeId: tgt.id,
        message: `Incompatible types: "${src.label}" outputs ${srcSpec.outputType}, but "${tgt.label}" expects ${tgtSpec.inputType}.`,
      });
    }
  }

  // Check required inputs & parameters
  for (const node of pipeline.nodes) {
    const spec = PIPELINE_NODE_SPECS[node.kind];
    const incoming = pipeline.edges.filter((e) => e.target === node.id);
    if (spec.inputType && incoming.length === 0) {
      issues.push({
        id: `node_missing_in_${node.id}`,
        severity: 'warning',
        source: 'pipeline',
        nodeId: node.id,
        message: `"${node.label}" has no incoming connection and will be skipped.`,
      });
    }
    if (node.kind === 'source' && dataset) {
      const ch = String(node.params.channel || '');
      if (ch && !dataset.channels.some((c) => c.key === ch)) {
        issues.push({
          id: `src_bad_ch_${node.id}`,
          severity: 'warning',
          source: 'data',
          nodeId: node.id,
          message: `Source channel "${ch}" not found in "${dataset.name}"; fallback to first channel.`,
        });
      }
    }
    if (node.kind === 'moving_average' || node.kind === 'median_filter') {
      const w = Number(node.params.windowSize);
      if (!Number.isFinite(w) || w < 1 || w > 501) {
        issues.push({
          id: `param_win_${node.id}`,
          severity: 'error',
          source: 'config',
          nodeId: node.id,
          message: `"${node.label}" windowSize must be between 1 and 501.`,
        });
      }
    }
    if (node.kind === 'ema') {
      const a = Number(node.params.alpha);
      if (!Number.isFinite(a) || a <= 0 || a > 1) {
        issues.push({
          id: `param_alpha_${node.id}`,
          severity: 'error',
          source: 'config',
          nodeId: node.id,
          message: `"${node.label}" alpha must be in (0, 1].`,
        });
      }
    }
    if (node.kind === 'resample') {
      const f = Number(node.params.factor);
      if (!Number.isFinite(f) || f < 0.25 || f > 4) {
        issues.push({
          id: `param_factor_${node.id}`,
          severity: 'error',
          source: 'config',
          nodeId: node.id,
          message: `"${node.label}" resample factor must be between 0.25 and 4.`,
        });
      }
    }
  }

  // Detect cycles with Kahn's algorithm
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of pipeline.nodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of pipeline.edges) {
    if (inDegree.has(e.target) && adj.has(e.source)) {
      adj.get(e.source)!.push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    }
  }
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  let visited = 0;
  while (queue.length > 0) {
    const id = queue.shift()!;
    visited++;
    for (const nxt of adj.get(id) ?? []) {
      const nd = (inDegree.get(nxt) ?? 1) - 1;
      inDegree.set(nxt, nd);
      if (nd === 0) queue.push(nxt);
    }
  }
  if (visited < pipeline.nodes.length) {
    issues.push({
      id: 'pipe_cycle',
      severity: 'error',
      source: 'pipeline',
      message: 'Pipeline contains a cycle. Directed acyclic graphs (DAG) are required for execution.',
    });
  }

  return issues;
}

export function executePipeline(
  pipeline: PipelineConfig,
  dataset: Dataset,
  detectorFallback: DetectorParams
): PipelineExecutionReport {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const issues = validatePipeline(pipeline, dataset);
  const hasBlockingError = issues.some((i) => i.severity === 'error');
  if (hasBlockingError) {
    return {
      ok: false,
      totalMs: 0,
      nodeOrder: [],
      results: {},
      issues,
      finalEvents: [],
    };
  }

  // Kahn topological sort
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  const nodeMap = new Map(pipeline.nodes.map((n) => [n.id, n]));
  for (const n of pipeline.nodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
    incoming.set(n.id, []);
  }
  for (const e of pipeline.edges) {
    adj.get(e.source)!.push(e.target);
    incoming.get(e.target)!.push(e.source);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }
  const q: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) q.push(id);
  }
  const order: string[] = [];
  while (q.length > 0) {
    const id = q.shift()!;
    order.push(id);
    for (const nxt of adj.get(id) ?? []) {
      const nd = (inDegree.get(nxt) ?? 1) - 1;
      inDegree.set(nxt, nd);
      if (nd === 0) q.push(nxt);
    }
  }

  const results: Record<string, NodeExecutionResult> = {};
  let finalEvents: AnomalyEvent[] = [];

  for (const id of order) {
    const node = nodeMap.get(id)!;
    const nt0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const parents = incoming.get(id) ?? [];
    const parentRes = parents.length > 0 ? results[parents[0]] : undefined;
    const spec = PIPELINE_NODE_SPECS[node.kind];

    if (node.kind === 'source') {
      const desiredCh = String(node.params.channel || '');
      const ch = dataset.channels.find((c) => c.key === desiredCh) ?? dataset.channels[0];
      const raw = ch ? dataset.data[ch.key] ?? [] : [];
      const interp = linearInterpolate(raw);
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: spec.outputType,
        sampleCount: interp.length,
        executionMs: Math.max(0.05, Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - nt0).toFixed(2))),
        values: interp,
        timestamps: [...dataset.timestamps],
      };
      continue;
    }

    if (!parentRes) {
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: spec.outputType,
        sampleCount: 0,
        executionMs: 0,
        error: 'Skipped (no upstream input).',
      };
      continue;
    }

    const inVals = parentRes.values ?? [];
    const inTs = parentRes.timestamps ?? dataset.timestamps;

    if (node.kind === 'interpolate') {
      const out = linearInterpolate(inVals);
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.1,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'resample') {
      const factor = Number(node.params.factor ?? 1);
      const r = resampleSeries(inTs, inVals, factor);
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: r.values.length,
        executionMs: 0.2,
        values: r.values,
        timestamps: r.timestamps,
      };
    } else if (node.kind === 'detrend') {
      const out = detrendLinear(inVals);
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.1,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'normalize') {
      const out = normalizeMinMax(inVals);
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.1,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'standardize') {
      const out = standardizeZ(inVals);
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.1,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'moving_average') {
      const out = movingAverage(inVals, Number(node.params.windowSize ?? 9));
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.15,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'ema') {
      const out = exponentialSmoothing(inVals, Number(node.params.alpha ?? 0.25));
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.1,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'median_filter') {
      const out = medianFilter(inVals, Number(node.params.windowSize ?? 5));
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.25,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'lowpass') {
      const out = butterworthLowpass(inVals, Number(node.params.highCutHz ?? 2.2), dataset.sampleRateHz);
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.2,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'highpass') {
      const out = butterworthHighpass(inVals, Number(node.params.lowCutHz ?? 0.4), dataset.sampleRateHz);
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.2,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'bandpass') {
      const out = butterworthBandpass(
        inVals,
        Number(node.params.lowCutHz ?? 0.4),
        Number(node.params.highCutHz ?? 3.2),
        dataset.sampleRateHz
      );
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'timeseries',
        sampleCount: out.length,
        executionMs: 0.3,
        values: out,
        timestamps: inTs,
      };
    } else if (node.kind === 'fft') {
      const win = (node.params.window as 'hanning' | 'hamming' | 'blackman' | 'none') || 'hanning';
      const specRes = computeFFT(inVals, dataset.sampleRateHz, win, true);
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'spectrum',
        sampleCount: specRes.frequencies.length,
        executionMs: 0.4,
        spectrum: {
          frequencies: specRes.frequencies,
          magnitudes: specRes.magnitudes,
          dominantFreqHz: specRes.dominantFreqHz,
        },
      };
    } else if (node.kind === 'detector') {
      const method = (node.params.method as DetectorMethod) || detectorFallback.method;
      const runParams: DetectorParams = {
        ...detectorFallback,
        method,
        sensitivity: Number(node.params.sensitivity ?? detectorFallback.sensitivity),
        windowSize: Number(node.params.windowSize ?? detectorFallback.windowSize),
        contamination: Number(node.params.contamination ?? detectorFallback.contamination),
      };
      const chMeta = dataset.channels.find((c) => c.key === runParams.channel) ?? dataset.channels[0];
      const detOut = runAnomalyDetector(
        dataset.id,
        inTs,
        inVals,
        runParams,
        chMeta?.unit ?? '',
        dataset.data
      );
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: 'events',
        sampleCount: detOut.events.length,
        executionMs: detOut.executionMs,
        events: detOut.events,
        scores: detOut.scores,
        flags: detOut.flags,
        threshold: detOut.threshold,
        values: inVals,
        timestamps: inTs,
      };
      finalEvents = detOut.events;
    } else if (node.kind === 'sink') {
      const evts = parentRes.events ?? [];
      results[id] = {
        nodeId: id,
        kind: node.kind,
        outputType: null,
        sampleCount: evts.length,
        executionMs: 0.05,
        events: evts,
      };
      finalEvents = evts;
    }
  }

  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    ok: true,
    totalMs: Math.max(0.2, Number((tEnd - tStart).toFixed(2))),
    nodeOrder: order,
    results,
    issues,
    finalEvents,
  };
}

/** Layered topological auto-layout placing nodes cleanly left-to-right without overlap */
export function autoLayoutPipeline(pipeline: PipelineConfig): PipelineConfig {
  const depth = new Map<string, number>();
  const parents = new Map<string, string[]>();
  pipeline.nodes.forEach((n) => {
    depth.set(n.id, 0);
    parents.set(n.id, []);
  });
  pipeline.edges.forEach((e) => {
    if (parents.has(e.target)) parents.get(e.target)!.push(e.source);
  });
  // Relax longest path depths (bounded by node count)
  for (let pass = 0; pass < pipeline.nodes.length; pass++) {
    for (const n of pipeline.nodes) {
      const ps = parents.get(n.id) ?? [];
      if (ps.length === 0) continue;
      const maxParent = Math.max(...ps.map((p) => depth.get(p) ?? 0));
      depth.set(n.id, Math.max(depth.get(n.id) ?? 0, maxParent + 1));
    }
  }
  const columns = new Map<number, PipelineNode[]>();
  for (const n of pipeline.nodes) {
    const col = depth.get(n.id) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(n);
    columns.set(col, list);
  }
  const colSpacing = 224;
  const rowSpacing = 122;
  const updated = pipeline.nodes.map((n) => {
    const col = depth.get(n.id) ?? 0;
    const list = columns.get(col) ?? [n];
    const rowIdx = list.findIndex((item) => item.id === n.id);
    const totalH = (list.length - 1) * rowSpacing;
    const startY = Math.max(36, 175 - totalH / 2);
    return {
      ...n,
      x: 36 + col * colSpacing,
      y: Math.round(startY + rowIdx * rowSpacing),
    };
  });
  return { ...pipeline, nodes: updated, updatedAt: new Date().toISOString() };
}

export interface PipelinePresetTemplate {
  id: string;
  name: string;
  description: string;
  build: (datasetId: string, channel: string) => PipelineConfig;
}

export const PIPELINE_PRESETS: PipelinePresetTemplate[] = [
  {
    id: 'preset_bearing_iqr',
    name: 'Bearing Fault (Despike + IQR)',
    description: 'Interpolate gaps, apply median filter, run Tukey IQR detection, and branch to FFT spectrum.',
    build: (datasetId, channel) => ({
      id: `pipe_${Date.now().toString(36)}_b`,
      name: 'Bearing Fault (Despike + IQR)',
      description: 'Interpolate gaps, median filter, IQR fence detector, and FFT branch.',
      datasetId,
      updatedAt: new Date().toISOString(),
      nodes: [
        { id: 'p_src', kind: 'source', label: 'Signal Source', x: 36, y: 150, params: { channel } },
        { id: 'p_int', kind: 'interpolate', label: 'Interpolate Gaps', x: 260, y: 150, params: {} },
        { id: 'p_med', kind: 'median_filter', label: 'Median Filter', x: 484, y: 150, params: { windowSize: 5 } },
        { id: 'p_det', kind: 'detector', label: 'IQR Detector', x: 708, y: 92, params: { method: 'iqr', sensitivity: 1.5, windowSize: 32, contamination: 0.04 } },
        { id: 'p_fft', kind: 'fft', label: 'FFT Spectrum', x: 708, y: 224, params: { window: 'hanning' } },
        { id: 'p_snk', kind: 'sink', label: 'Alert Sink', x: 932, y: 92, params: { minSeverity: 'low' } },
      ] as PipelineNode[],
      edges: [
        { id: 'pe1', source: 'p_src', target: 'p_int' },
        { id: 'pe2', source: 'p_int', target: 'p_med' },
        { id: 'pe3', source: 'p_med', target: 'p_det' },
        { id: 'pe4', source: 'p_med', target: 'p_fft' },
        { id: 'pe5', source: 'p_det', target: 'p_snk' },
      ],
    }),
  },
  {
    id: 'preset_bandpass_vib',
    name: 'Bandpass Vibration Diagnostics',
    description: 'Linear detrend, zero-phase Butterworth bandpass (0.4–3.2 Hz), FFT harmonic check, and Rolling Z detector.',
    build: (datasetId, channel) => ({
      id: `pipe_${Date.now().toString(36)}_v`,
      name: 'Bandpass Vibration Diagnostics',
      description: 'Detrend → Bandpass IIR → FFT & Rolling Z-Score.',
      datasetId,
      updatedAt: new Date().toISOString(),
      nodes: [
        { id: 'bp_src', kind: 'source', label: 'Signal Source', x: 36, y: 150, params: { channel } },
        { id: 'bp_dt', kind: 'detrend', label: 'Linear Detrend', x: 260, y: 150, params: {} },
        { id: 'bp_flt', kind: 'bandpass', label: 'Bandpass (IIR)', x: 484, y: 150, params: { lowCutHz: 0.4, highCutHz: 3.2 } },
        { id: 'bp_fft', kind: 'fft', label: 'FFT Spectrum', x: 708, y: 224, params: { window: 'blackman' } },
        { id: 'bp_det', kind: 'detector', label: 'Rolling Z Detector', x: 708, y: 92, params: { method: 'rolling_zscore', sensitivity: 3.0, windowSize: 36, contamination: 0.04 } },
        { id: 'bp_snk', kind: 'sink', label: 'Alert Sink', x: 932, y: 92, params: { minSeverity: 'medium' } },
      ] as PipelineNode[],
      edges: [
        { id: 'be1', source: 'bp_src', target: 'bp_dt' },
        { id: 'be2', source: 'bp_dt', target: 'bp_flt' },
        { id: 'be3', source: 'bp_flt', target: 'bp_fft' },
        { id: 'be4', source: 'bp_flt', target: 'bp_det' },
        { id: 'be5', source: 'bp_det', target: 'bp_snk' },
      ],
    }),
  },
  {
    id: 'preset_lowpass_smooth',
    name: 'Lowpass Trend + Isolation Forest',
    description: 'Smooth high-frequency noise with Butterworth lowpass and flag anomalies using Isolation Forest.',
    build: (datasetId, channel) => ({
      id: `pipe_${Date.now().toString(36)}_l`,
      name: 'Lowpass Trend + Isolation Forest',
      description: 'Interpolate → Lowpass IIR → Standardize → Isolation Forest.',
      datasetId,
      updatedAt: new Date().toISOString(),
      nodes: [
        { id: 'lp_src', kind: 'source', label: 'Signal Source', x: 36, y: 150, params: { channel } },
        { id: 'lp_int', kind: 'interpolate', label: 'Interpolate', x: 260, y: 150, params: {} },
        { id: 'lp_flt', kind: 'lowpass', label: 'Lowpass (IIR)', x: 484, y: 150, params: { highCutHz: 1.8 } },
        { id: 'lp_det', kind: 'detector', label: 'Isolation Forest', x: 708, y: 150, params: { method: 'isolation_forest', sensitivity: 2.5, windowSize: 32, contamination: 0.04 } },
        { id: 'lp_snk', kind: 'sink', label: 'Alert Sink', x: 932, y: 150, params: { minSeverity: 'low' } },
      ] as PipelineNode[],
      edges: [
        { id: 'le1', source: 'lp_src', target: 'lp_int' },
        { id: 'le2', source: 'lp_int', target: 'lp_flt' },
        { id: 'le3', source: 'lp_flt', target: 'lp_det' },
        { id: 'le4', source: 'lp_det', target: 'lp_snk' },
      ],
    }),
  },
];
