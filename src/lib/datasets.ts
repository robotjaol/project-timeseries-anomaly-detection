import type { Dataset, DeploymentSpec, DetectorParams, PipelineConfig } from '../types/workbench';

/** Deterministic PRNG for repeatable industrial signal synthesis */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng: () => number): number {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

const BASE_EPOCH = Date.parse('2026-12-26T06:00:00.000Z');

export function buildIndustrialMotorDataset(): Dataset {
  const rng = createRng(10421);
  const n = 900;
  const fs = 10; // 10 Hz => 90s telemetry capture
  const dtMs = 1000 / fs;
  const timestamps: number[] = [];
  const vib: Array<number | null> = [];
  const current: Array<number | null> = [];
  const temp: Array<number | null> = [];
  const rpm: Array<number | null> = [];

  for (let i = 0; i < n; i++) {
    const t = i / fs;
    timestamps.push(BASE_EPOCH + Math.round(i * dtMs));

    // Nominal shaft speed ~1780 RPM with subtle load dip around 42-50s
    let speedVal = 1780 + 8 * Math.sin(0.18 * t) + gaussian(rng) * 3.2;
    // Contextual regime shift (load surge)
    const isLoadShift = i >= 410 && i <= 455;
    if (isLoadShift) {
      speedVal -= 48 * Math.sin(((i - 410) / 45) * Math.PI);
    }

    // Vibration RMS (mm/s): base harmonic + bearing fault collective regime
    let vibVal =
      1.85 +
      0.34 * Math.sin(2 * Math.PI * 1.45 * t) +
      0.16 * Math.sin(2 * Math.PI * 3.1 * t) +
      gaussian(rng) * 0.11;

    // Motor current (A)
    let curVal =
      14.2 +
      1.15 * Math.sin(0.18 * t - 0.35) +
      0.28 * Math.sin(2 * Math.PI * 1.45 * t) +
      gaussian(rng) * 0.24;

    // Bearing temperature (°C): slow thermal rise + degradation heating
    let tempVal = 52.4 + 0.008 * i + 0.45 * Math.sin(0.05 * t) + gaussian(rng) * 0.14;

    // Point impulse spikes (bearing impact / sensor glitch)
    if (i === 185 || i === 186) vibVal += 3.9;
    if (i === 320) vibVal += 3.4;

    // Contextual current surge during load shift
    if (isLoadShift) {
      curVal += 4.2 + 0.8 * Math.sin(((i - 410) / 45) * Math.PI);
      vibVal += 0.95;
    }

    // Collective bearing inner-race degradation (samples 620..735)
    if (i >= 620 && i <= 735) {
      const ramp = Math.sin(((i - 620) / 115) * Math.PI);
      vibVal += 1.9 + 1.45 * ramp + 0.65 * Math.sin(2 * Math.PI * 3.6 * t);
      curVal += 1.35 * ramp;
      tempVal += 4.8 * ((i - 620) / 115);
    }
    if (i > 735) {
      tempVal += 4.8 * Math.exp(-(i - 735) / 160);
    }

    // Inject a few realistic telemetry dropouts (missing values)
    vib.push(i === 248 || i === 249 || i === 540 ? null : Number(vibVal.toFixed(4)));
    current.push(i === 540 ? null : Number(curVal.toFixed(4)));
    temp.push(Number(tempVal.toFixed(3)));
    rpm.push(Number(speedVal.toFixed(2)));
  }

  return {
    id: 'ds_industrial_motor',
    name: 'Industrial Motor — Line 3 Drive',
    category: 'Industrial',
    description:
      'Predictive monitoring telemetry from a 15 kW 3-phase induction motor (vibration RMS, stator current, bearing housing temperature, and shaft speed). Includes point impacts, contextual load shift, and collective bearing degradation.',
    sampleRateHz: fs,
    source: 'sample',
    createdAt: '2026-12-26T06:00:00.000Z',
    timestamps,
    channels: [
      { key: 'vibration_rms', label: 'Vibration RMS', unit: 'mm/s', color: '#1d4ed8', description: 'Drive-end radial accelerometer RMS velocity' },
      { key: 'motor_current', label: 'Motor Current', unit: 'A', color: '#0f766e', description: 'Phase-A RMS stator current' },
      { key: 'bearing_temp', label: 'Bearing Temp', unit: '°C', color: '#b45309', description: 'Drive-end RTD bearing housing temperature' },
      { key: 'shaft_rpm', label: 'Shaft Speed', unit: 'RPM', color: '#6d28d9', description: 'Optical tachometer rotational speed' },
    ],
    data: {
      vibration_rms: vib,
      motor_current: current,
      bearing_temp: temp,
      shaft_rpm: rpm,
    },
    groundTruth: [
      { id: 'gt_m1', startIndex: 185, endIndex: 187, channel: 'vibration_rms', kind: 'point', label: 'Impact spike #1' },
      { id: 'gt_m2', startIndex: 320, endIndex: 321, channel: 'vibration_rms', kind: 'point', label: 'Impact spike #2' },
      { id: 'gt_m3', startIndex: 410, endIndex: 455, channel: 'vibration_rms', kind: 'contextual', label: 'Load-shift transient' },
      { id: 'gt_m4', startIndex: 410, endIndex: 455, channel: 'motor_current', kind: 'contextual', label: 'Stator current surge' },
      { id: 'gt_m5', startIndex: 620, endIndex: 735, channel: 'vibration_rms', kind: 'collective', label: 'Bearing race wear burst' },
    ],
    notes: 'Synthetic ground truth embedded strictly for browser-side evaluation benchmarks.',
  };
}

export function buildCentrifugalPumpDataset(): Dataset {
  const rng = createRng(20887);
  const n = 720;
  const fs = 5;
  const dtMs = 1000 / fs;
  const timestamps: number[] = [];
  const suction: Array<number | null> = [];
  const discharge: Array<number | null> = [];
  const flow: Array<number | null> = [];
  const acoustic: Array<number | null> = [];

  for (let i = 0; i < n; i++) {
    const t = i / fs;
    // Inject one duplicate timestamp artifact at i=300 to demonstrate Data Explorer diagnostics
    const ts = i === 300 ? timestamps[i - 1] : BASE_EPOCH + Math.round(i * dtMs);
    timestamps.push(ts);

    let pSuc = 2.4 + 0.14 * Math.sin(0.25 * t) + gaussian(rng) * 0.04;
    let pDis = 7.8 + 0.22 * Math.sin(0.25 * t + 0.2) + gaussian(rng) * 0.08;
    let flw = 148 + 4.5 * Math.sin(0.25 * t) + gaussian(rng) * 1.1;
    let ac = 41 + 1.2 * Math.sin(2 * Math.PI * 0.7 * t) + gaussian(rng) * 0.65;

    // Cavitation event
    if (i >= 240 && i <= 315) {
      pSuc -= 0.75;
      pDis -= 0.9 + gaussian(rng) * 0.35;
      flw -= 16;
      ac += 11.5 + 3.2 * Math.sin(2 * Math.PI * 1.8 * t);
    }
    // Pressure spike
    if (i === 520 || i === 521) {
      pDis += 2.6;
      ac += 9.0;
    }

    suction.push(i >= 440 && i <= 443 ? null : Number(pSuc.toFixed(3)));
    discharge.push(Number(pDis.toFixed(3)));
    flow.push(i === 120 || i === 121 ? null : Number(flw.toFixed(2)));
    acoustic.push(Number(ac.toFixed(2)));
  }

  return {
    id: 'ds_centrifugal_pump',
    name: 'Centrifugal Pump — Cooling Loop',
    category: 'Industrial',
    description:
      'Suction/discharge pressure, volumetric flow, and acoustic cavitation monitoring. Contains deliberate missing values and a duplicate timestamp to exercise data-quality validation.',
    sampleRateHz: fs,
    source: 'sample',
    createdAt: '2026-12-26T05:20:00.000Z',
    timestamps,
    channels: [
      { key: 'suction_bar', label: 'Suction Pressure', unit: 'bar', color: '#0369a1' },
      { key: 'discharge_bar', label: 'Discharge Pressure', unit: 'bar', color: '#1d4ed8' },
      { key: 'flow_m3h', label: 'Flow Rate', unit: 'm³/h', color: '#0f766e' },
      { key: 'acoustic_db', label: 'Acoustic RMS', unit: 'dB', color: '#be123c' },
    ],
    data: {
      suction_bar: suction,
      discharge_bar: discharge,
      flow_m3h: flow,
      acoustic_db: acoustic,
    },
    groundTruth: [
      { id: 'gt_p1', startIndex: 240, endIndex: 315, channel: 'acoustic_db', kind: 'collective', label: 'Cavitation regime' },
      { id: 'gt_p2', startIndex: 520, endIndex: 521, channel: 'discharge_bar', kind: 'point', label: 'Water hammer spike' },
    ],
  };
}

export function buildPowerSubstationDataset(): Dataset {
  const rng = createRng(44192);
  const n = 720;
  const fs = 1;
  const timestamps: number[] = [];
  const activeKw: Array<number | null> = [];
  const reactiveKvar: Array<number | null> = [];
  const voltageV: Array<number | null> = [];
  const xfmrTemp: Array<number | null> = [];

  let cumulativeOffset = 0;
  for (let i = 0; i < n; i++) {
    // Inject mild irregular sampling jitter at i=400..408
    const dt = i >= 400 && i <= 408 ? 1450 : 1000;
    if (i > 0) cumulativeOffset += dt;
    timestamps.push(BASE_EPOCH + cumulativeOffset);

    let kw = 420 + 42 * Math.sin((2 * Math.PI * i) / 360) + gaussian(rng) * 4.2;
    let kvar = 135 + 14 * Math.sin((2 * Math.PI * i) / 360 + 0.4) + gaussian(rng) * 2.1;
    let v = 400 + 2.2 * Math.sin((2 * Math.PI * i) / 180) + gaussian(rng) * 0.7;
    let t = 61.5 + 0.01 * i + gaussian(rng) * 0.12;

    if (i >= 180 && i <= 205) {
      v -= 28;
      kw += 64;
      kvar += 38;
    }
    if (i === 515) {
      kw += 145;
      v -= 18;
    }
    if (i >= 560 && i <= 620) {
      t += 9.5 * ((i - 560) / 60);
      kw += 35;
    }

    activeKw.push(Number(kw.toFixed(2)));
    reactiveKvar.push(Number(kvar.toFixed(2)));
    voltageV.push(Number(v.toFixed(2)));
    xfmrTemp.push(Number(t.toFixed(2)));
  }

  return {
    id: 'ds_power_substation',
    name: 'Power Substation — Feeder B2',
    category: 'Electrical',
    description:
      'Low-frequency electrical feeder telemetry (active power, reactive power, line voltage, transformer oil temperature) featuring a voltage sag, switching transient, and irregular sampling interval.',
    sampleRateHz: fs,
    source: 'sample',
    createdAt: '2026-12-26T04:45:00.000Z',
    timestamps,
    channels: [
      { key: 'active_kw', label: 'Active Power', unit: 'kW', color: '#1d4ed8' },
      { key: 'reactive_kvar', label: 'Reactive Power', unit: 'kVAR', color: '#6d28d9' },
      { key: 'line_voltage', label: 'Line Voltage', unit: 'V', color: '#0f766e' },
      { key: 'xfmr_temp', label: 'Transformer Temp', unit: '°C', color: '#b45309' },
    ],
    data: {
      active_kw: activeKw,
      reactive_kvar: reactiveKvar,
      line_voltage: voltageV,
      xfmr_temp: xfmrTemp,
    },
    groundTruth: [
      { id: 'gt_e1', startIndex: 180, endIndex: 205, channel: 'line_voltage', kind: 'collective', label: 'Voltage sag event' },
      { id: 'gt_e2', startIndex: 515, endIndex: 516, channel: 'active_kw', kind: 'point', label: 'Inrush transient' },
    ],
  };
}

export function buildMultivariateSyntheticDataset(): Dataset {
  const rng = createRng(99103);
  const n = 640;
  const fs = 20;
  const dtMs = 1000 / fs;
  const timestamps: number[] = [];
  const s1: Array<number | null> = [];
  const s2: Array<number | null> = [];
  const s3: Array<number | null> = [];

  for (let i = 0; i < n; i++) {
    const t = i / fs;
    timestamps.push(BASE_EPOCH + Math.round(i * dtMs));
    const base = Math.sin(2 * Math.PI * 1.2 * t) + 0.45 * Math.sin(2 * Math.PI * 3.8 * t);
    let a = base + gaussian(rng) * 0.14;
    // Delayed correlated channel (lags s1 by ~6 samples)
    const tLag = Math.max(0, i - 6) / fs;
    let b = 0.85 * (Math.sin(2 * Math.PI * 1.2 * tLag) + 0.45 * Math.sin(2 * Math.PI * 3.8 * tLag)) + gaussian(rng) * 0.16;
    // Anti-correlated residual / chirp
    let c = -0.7 * base + 0.25 * Math.cos(2 * Math.PI * 2.1 * t) + gaussian(rng) * 0.15;

    if (i === 160) a += 3.1;
    if (i >= 350 && i <= 395) {
      a += 1.45 * Math.sin(2 * Math.PI * 4.5 * t);
      c += 1.9;
    }

    s1.push(Number(a.toFixed(4)));
    s2.push(Number(b.toFixed(4)));
    s3.push(Number(c.toFixed(4)));
  }

  return {
    id: 'ds_synthetic_mv',
    name: 'Synthetic Multivariate Benchmark',
    category: 'Synthetic',
    description:
      'Clean 3-channel synthetic dataset with known dual-tone spectrum (1.2 Hz & 3.8 Hz), 6-sample lag coupling, and embedded point + collective anomalies for validating FFT and lag analysis.',
    sampleRateHz: fs,
    source: 'sample',
    createdAt: '2026-12-26T04:00:00.000Z',
    timestamps,
    channels: [
      { key: 'sig_primary', label: 'Primary Tone', unit: 'a.u.', color: '#1d4ed8' },
      { key: 'sig_lagged', label: 'Lagged Coupled', unit: 'a.u.', color: '#0f766e' },
      { key: 'sig_inverse', label: 'Inverse Harmonic', unit: 'a.u.', color: '#b45309' },
    ],
    data: {
      sig_primary: s1,
      sig_lagged: s2,
      sig_inverse: s3,
    },
    groundTruth: [
      { id: 'gt_s1', startIndex: 160, endIndex: 161, channel: 'sig_primary', kind: 'point', label: 'Dirac spike' },
      { id: 'gt_s2', startIndex: 350, endIndex: 395, channel: 'sig_primary', kind: 'collective', label: '4.5 Hz burst' },
    ],
  };
}

export function createInitialDatasets(): Dataset[] {
  return [
    buildIndustrialMotorDataset(),
    buildCentrifugalPumpDataset(),
    buildPowerSubstationDataset(),
    buildMultivariateSyntheticDataset(),
  ];
}

export function createInitialPipelines(): PipelineConfig[] {
  return [
    {
      id: 'pipe_motor_bearing',
      name: 'Motor Bearing Fault Pipeline',
      description: 'Interpolate dropouts, remove linear drift, apply median despiking, branch to FFT spectrum and Rolling Z-Score detector.',
      datasetId: 'ds_industrial_motor',
      updatedAt: '2026-12-26T06:00:00.000Z',
      nodes: [
        { id: 'n_src', kind: 'source', label: 'Vibration Source', x: 36, y: 120, params: { channel: 'vibration_rms' } },
        { id: 'n_interp', kind: 'interpolate', label: 'Interpolate Gaps', x: 256, y: 120, params: {} },
        { id: 'n_ema', kind: 'ema', label: 'EMA Smooth', x: 476, y: 120, params: { alpha: 0.45 } },
        { id: 'n_det', kind: 'detector', label: 'Rolling Z Detector', x: 700, y: 72, params: { method: 'rolling_zscore', sensitivity: 3.1, windowSize: 36, contamination: 0.04 } },
        { id: 'n_fft', kind: 'fft', label: 'FFT Spectrum', x: 700, y: 230, params: { window: 'hanning' } },
        { id: 'n_sink', kind: 'sink', label: 'Alert & Spec Sink', x: 924, y: 72, params: { minSeverity: 'medium' } },
      ],
      edges: [
        { id: 'e1', source: 'n_src', target: 'n_interp' },
        { id: 'e2', source: 'n_interp', target: 'n_ema' },
        { id: 'e3', source: 'n_ema', target: 'n_det' },
        { id: 'e4', source: 'n_ema', target: 'n_fft' },
        { id: 'e5', source: 'n_det', target: 'n_sink' },
      ],
    },
    {
      id: 'pipe_current_load',
      name: 'Stator Current Load Monitor',
      description: 'Standardize stator current and run Isolation Forest anomaly scoring.',
      datasetId: 'ds_industrial_motor',
      updatedAt: '2026-12-26T05:30:00.000Z',
      nodes: [
        { id: 'c_src', kind: 'source', label: 'Current Source', x: 40, y: 120, params: { channel: 'motor_current' } },
        { id: 'c_detrend', kind: 'detrend', label: 'Linear Detrend', x: 265, y: 120, params: {} },
        { id: 'c_std', kind: 'standardize', label: 'Z-Standardize', x: 490, y: 120, params: {} },
        { id: 'c_det', kind: 'detector', label: 'Isolation Forest', x: 715, y: 120, params: { method: 'isolation_forest', sensitivity: 2.5, windowSize: 28, contamination: 0.05 } },
        { id: 'c_sink', kind: 'sink', label: 'Event Sink', x: 935, y: 120, params: { minSeverity: 'low' } },
      ],
      edges: [
        { id: 'ce1', source: 'c_src', target: 'c_detrend' },
        { id: 'ce2', source: 'c_detrend', target: 'c_std' },
        { id: 'ce3', source: 'c_std', target: 'c_det' },
        { id: 'ce4', source: 'c_det', target: 'c_sink' },
      ],
    },
  ];
}

export const DEFAULT_DETECTOR_PARAMS: DetectorParams = {
  method: 'rolling_zscore',
  channel: 'vibration_rms',
  sensitivity: 3.1,
  threshold: 3.1,
  lowerThreshold: 0.4,
  upperThreshold: 3.8,
  windowSize: 36,
  contamination: 0.04,
  minCollectiveLength: 6,
  numTrees: 32,
  subSampleSize: 128,
};

export const INITIAL_DEPLOYMENT_SPEC: DeploymentSpec = {
  id: 'dep_motor_line3',
  name: 'Motor Bearing Monitor Service',
  serviceSlug: 'motor-bearing-detector',
  version: '0.1.0-draft',
  runtime: 'python-fastapi',
  samplingRateHz: 10,
  batchWindow: 128,
  datasetId: 'ds_industrial_motor',
  pipelineId: 'pipe_motor_bearing',
  detectorParams: DEFAULT_DETECTOR_PARAMS,
  status: 'template_only',
  updatedAt: '2026-12-26T06:00:00.000Z',
};
