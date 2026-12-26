import type {
  AnomalyEvent,
  Dataset,
  DeploymentSpec,
  DetectorParams,
  ExperimentRecord,
  PipelineConfig,
  ProjectAnnotation,
  WorkspaceView,
} from '../types/workbench';

const STORAGE_KEY = 'siglab_workbench_v1';

export interface SettingsSnapshot {
  detectorParams: DetectorParams;
  deploymentSpec: Pick<
    DeploymentSpec,
    'name' | 'serviceSlug' | 'samplingRateHz' | 'batchWindow'
  >;
  theme: 'light' | 'dark';
  showWorkflowStrip: boolean;
  defaultView: WorkspaceView;
  sidebarWidth: number;
  inspectorWidth: number;
  consoleHeight: number;
  savedAt: string;
}

export interface PersistedSnapshot {
  theme: 'light' | 'dark';
  activeProjectName: string;
  activeDatasetId: string;
  activePipelineId: string;
  customDatasets: Dataset[];
  pipelines: PipelineConfig[];
  detectorParams: DetectorParams;
  experiments: ExperimentRecord[];
  deployments: DeploymentSpec[];
  annotations: ProjectAnnotation[];
  eventStatuses: Record<string, { status: AnomalyEvent['status']; note?: string }>;
  defaultView?: WorkspaceView;
  previousSettings?: SettingsSnapshot | null;
  savedSettingsSnapshot?: SettingsSnapshot | null;
}

export function loadPersistedState(): Partial<PersistedSnapshot> | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    return parsed as Partial<PersistedSnapshot>;
  } catch {
    return null;
  }
}

export function savePersistedState(snapshot: PersistedSnapshot): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function clearPersistedState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // noop
  }
}
