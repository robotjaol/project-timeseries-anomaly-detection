export type WorkspaceView =
  | 'workbench'
  | 'explorer'
  | 'pipeline'
  | 'anomaly'
  | 'experiments'
  | 'multivariate'
  | 'realtime'
  | 'deployment';

export type AnomalyKind = 'point' | 'contextual' | 'collective';
export type SeverityLevel = 'low' | 'medium' | 'high' | 'critical';
export type InvestigationStatus = 'open' | 'investigating' | 'confirmed' | 'dismissed';

export type DetectorMethod =
  | 'threshold'
  | 'zscore'
  | 'rolling_zscore'
  | 'iqr'
  | 'moving_deviation'
  | 'isolation_forest'
  | 'mahalanobis'
  | 'reconstruction_error';

export type WindowFunctionType = 'none' | 'hanning' | 'hamming' | 'blackman';

export type ProcessingOp =
  | 'raw'
  | 'interpolate'
  | 'resample'
  | 'normalize'
  | 'standardize'
  | 'moving_average'
  | 'ema'
  | 'median_filter'
  | 'detrend'
  | 'lowpass'
  | 'highpass'
  | 'bandpass'
  | 'rolling_std';

export interface SignalChannelMeta {
  key: string;
  label: string;
  unit: string;
  color: string;
  description?: string;
}

export interface GroundTruthEvent {
  id: string;
  startIndex: number;
  endIndex: number;
  channel: string;
  kind: AnomalyKind;
  label: string;
}

export interface Dataset {
  id: string;
  name: string;
  category: 'Industrial' | 'Electrical' | 'Machining' | 'Synthetic' | 'Imported';
  description: string;
  sampleRateHz: number;
  source: 'sample' | 'imported';
  createdAt: string;
  timestamps: number[]; // Unix ms timestamps
  channels: SignalChannelMeta[];
  data: Record<string, Array<number | null>>;
  groundTruth: GroundTruthEvent[];
  notes?: string;
}

export interface ChannelQualityStats {
  key: string;
  label: string;
  type: 'numeric';
  count: number;
  missingCount: number;
  missingPct: number;
  min: number;
  max: number;
  mean: number;
  std: number;
  median: number;
  outlierCount: number;
}

export interface DataQualityReport {
  rowCount: number;
  channelCount: number;
  duplicateTimestampCount: number;
  nonMonotonicCount: number;
  irregularIntervalCount: number;
  nominalIntervalMs: number;
  minIntervalMs: number;
  maxIntervalMs: number;
  totalMissingValues: number;
  completenessPct: number;
  channelStats: ChannelQualityStats[];
  issues: Array<{
    severity: 'info' | 'warning' | 'error';
    code: string;
    message: string;
    channel?: string;
  }>;
}

export type PipelineNodeKind =
  | 'source'
  | 'interpolate'
  | 'resample'
  | 'normalize'
  | 'standardize'
  | 'moving_average'
  | 'ema'
  | 'median_filter'
  | 'lowpass'
  | 'highpass'
  | 'bandpass'
  | 'detrend'
  | 'fft'
  | 'detector'
  | 'sink';

export type PortDataType = 'timeseries' | 'spectrum' | 'events';

export interface PipelineNode {
  id: string;
  kind: PipelineNodeKind;
  label: string;
  x: number;
  y: number;
  params: Record<string, number | string | boolean>;
}

export interface PipelineEdge {
  id: string;
  source: string;
  target: string;
}

export interface PipelineConfig {
  id: string;
  name: string;
  description: string;
  datasetId: string;
  updatedAt: string;
  nodes: PipelineNode[];
  edges: PipelineEdge[];
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  source: 'pipeline' | 'data' | 'detector' | 'config';
  nodeId?: string;
  message: string;
}

export interface DetectorParams {
  method: DetectorMethod;
  channel: string;
  sensitivity: number; // 0.1 - 5.0
  threshold: number;
  lowerThreshold: number;
  upperThreshold: number;
  windowSize: number;
  contamination: number; // 0.005 - 0.25
  minCollectiveLength: number;
  numTrees: number;
  subSampleSize: number;
}

export interface AnomalyPointResult {
  index: number;
  timestamp: number;
  value: number;
  score: number;
  flagged: boolean;
  kind: AnomalyKind | null;
  reason: string;
}

export interface AnomalyEvent {
  id: string;
  datasetId: string;
  channel: string;
  method: DetectorMethod;
  startIndex: number;
  endIndex: number;
  startTimestamp: number;
  endTimestamp: number;
  peakValue: number;
  peakScore: number;
  thresholdUsed: number;
  kind: AnomalyKind;
  severity: SeverityLevel;
  status: InvestigationStatus;
  explanation: string;
  note?: string;
}

export interface DetectionRunOutput {
  method: DetectorMethod;
  channel: string;
  scores: number[];
  flags: boolean[];
  threshold: number;
  points: AnomalyPointResult[];
  events: AnomalyEvent[];
  executionMs: number;
  isApproximation: boolean;
  algorithmNote: string;
}

export interface EvaluationMetrics {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  fpr: number;
  accuracy: number;
  meanLatencySamples: number | null;
  meanLatencySec: number | null;
  detectedEventCount: number;
  groundTruthEventCount: number;
  matchedEventCount: number;
  eventPrecision: number;
  eventRecall: number;
  eventF1: number;
  falseAlarmEvents: number;
}

export interface ExperimentRecord {
  id: string;
  name: string;
  datasetId: string;
  channel: string;
  method: DetectorMethod;
  params: DetectorParams;
  metrics: EvaluationMetrics;
  thresholdSweep: Array<{
    threshold: number;
    precision: number;
    recall: number;
    f1: number;
    fpr: number;
  }>;
  executedAt: string;
  executionMs: number;
  metricOrigin: 'computed_browser';
  notes?: string;
}

export interface DeploymentSpec {
  id: string;
  name: string;
  serviceSlug: string;
  version: string;
  runtime: 'python-fastapi';
  samplingRateHz: number;
  batchWindow: number;
  datasetId: string;
  pipelineId: string;
  detectorParams: DetectorParams;
  status: 'template_only';
  updatedAt: string;
}

export interface ConsoleEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  source: string;
  message: string;
}

export interface ProjectAnnotation {
  id: string;
  datasetId: string;
  channel: string;
  index: number;
  timestamp: number;
  text: string;
  createdAt: string;
}

export interface WorkbenchState {
  activeProjectName: string;
  theme: 'light' | 'dark';
  activeView: WorkspaceView;
  activeDatasetId: string;
  activePipelineId: string;
  datasets: Dataset[];
  pipelines: PipelineConfig[];
  detectorParams: DetectorParams;
  events: AnomalyEvent[];
  experiments: ExperimentRecord[];
  deployments: DeploymentSpec[];
  annotations: ProjectAnnotation[];
  consoleLogs: ConsoleEntry[];
}
