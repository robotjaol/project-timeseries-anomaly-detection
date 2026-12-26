import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  GitBranch,
  HardDrive,
  History,
  LayoutPanelLeft,
  RotateCcw,
  Save,
  Search,
  Server,
  Sliders,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  Dataset,
  DeploymentSpec,
  DetectionRunOutput,
  DetectorMethod,
  DetectorParams,
  PipelineConfig,
  ValidationIssue,
  WorkspaceView,
} from '../../types/workbench';
import { computeSummaryStats } from '../../lib/dsp';
import { DETECTOR_META } from '../../lib/anomaly';
import { DEFAULT_DETECTOR_PARAMS, INITIAL_DEPLOYMENT_SPEC } from '../../lib/datasets';
import type { SettingsSnapshot } from '../../lib/storage';
import { WORKSPACE_NAV } from './Sidebar';
import { Button } from '../ui/button';
import { Input, Select, SettingsSlider, Switch } from '../ui/controls';
import { SegmentedTabs } from '../ui/primitives';
import { cn, formatNum } from '../../lib/utils';

type CategoryId =
  | 'general'
  | 'interface'
  | 'data'
  | 'detection'
  | 'advanced'
  | 'deployment'
  | 'storage';

interface CategoryDef {
  id: CategoryId;
  title: string;
  description: string;
  mode: 'immediate' | 'staged' | 'info';
  icon: React.ComponentType<{ className?: string }>;
  keywords: string[];
}

const CATEGORIES: CategoryDef[] = [
  {
    id: 'general',
    title: 'General',
    description: 'Appearance, startup view & workflow bar',
    mode: 'immediate',
    icon: Sliders,
    keywords: ['theme', 'light', 'dark', 'appearance', 'startup', 'default view', 'workflow', 'guide', 'bar'],
  },
  {
    id: 'interface',
    title: 'Interface & Layout',
    description: 'Sidebar, inspector & console geometry',
    mode: 'immediate',
    icon: LayoutPanelLeft,
    keywords: ['sidebar', 'rail', 'inspector', 'console', 'width', 'height', 'pane', 'layout', 'resize'],
  },
  {
    id: 'data',
    title: 'Data & Channel',
    description: 'Active dataset, channel & signal stats',
    mode: 'immediate',
    icon: Database,
    keywords: ['dataset', 'channel', 'sample rate', 'mean', 'rms', 'std', 'dominant', 'frequency', 'missing', 'stats'],
  },
  {
    id: 'detection',
    title: 'Anomaly Detection',
    description: 'Algorithm, sensitivity & thresholds',
    mode: 'staged',
    icon: Activity,
    keywords: ['anomaly', 'detector', 'algorithm', 'method', 'zscore', 'rolling', 'iqr', 'mahalanobis', 'isolation', 'reconstruction', 'threshold', 'sensitivity', 'lower', 'upper', 'limit'],
  },
  {
    id: 'advanced',
    title: 'Advanced Detection',
    description: 'Windowing, contamination & trees',
    mode: 'staged',
    icon: SlidersHorizontal,
    keywords: ['advanced', 'window', 'size', 'contamination', 'collective', 'length', 'isolation forest', 'trees', 'numtrees', 'subsample', 'memory', 'performance', 'latency'],
  },
  {
    id: 'deployment',
    title: 'Deployment Template',
    description: 'Service metadata for exported specs',
    mode: 'staged',
    icon: Server,
    keywords: ['deploy', 'service', 'name', 'slug', 'fastapi', 'sampling', 'rate', 'batch', 'window', 'template', 'spec'],
  },
  {
    id: 'storage',
    title: 'Data & Storage',
    description: 'Health, snapshots, export & resets',
    mode: 'info',
    icon: HardDrive,
    keywords: ['pipeline', 'health', 'error', 'warning', 'save', 'export', 'json', 'restore', 'previous', 'reset', 'defaults', 'workspace', 'storage', 'localstorage'],
  },
];

const DEFAULT_EXPANDED: Record<CategoryId, boolean> = {
  general: true,
  interface: false,
  data: false,
  detection: true,
  advanced: false,
  deployment: false,
  storage: false,
};

const EXPAND_STATE_KEY = 'siglab_settings_expanded_v1';

function loadExpandedState(): Record<CategoryId, boolean> {
  try {
    const raw = window.localStorage.getItem(EXPAND_STATE_KEY);
    if (!raw) return DEFAULT_EXPANDED;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_EXPANDED, ...parsed };
  } catch {
    return DEFAULT_EXPANDED;
  }
}

function sameDetectorParams(a: DetectorParams, b: DetectorParams): boolean {
  return (
    a.method === b.method &&
    a.channel === b.channel &&
    a.sensitivity === b.sensitivity &&
    a.threshold === b.threshold &&
    a.lowerThreshold === b.lowerThreshold &&
    a.upperThreshold === b.upperThreshold &&
    a.windowSize === b.windowSize &&
    a.contamination === b.contamination &&
    a.minCollectiveLength === b.minCollectiveLength &&
    a.numTrees === b.numTrees &&
    a.subSampleSize === b.subSampleSize
  );
}

function sameSpecMeta(
  a: Pick<DeploymentSpec, 'name' | 'serviceSlug' | 'samplingRateHz' | 'batchWindow'>,
  b: Pick<DeploymentSpec, 'name' | 'serviceSlug' | 'samplingRateHz' | 'batchWindow'>
): boolean {
  return (
    a.name === b.name &&
    a.serviceSlug === b.serviceSlug &&
    a.samplingRateHz === b.samplingRateHz &&
    a.batchWindow === b.batchWindow
  );
}

interface RightInspectorProps {
  open: boolean;
  onClose: () => void;
  theme: 'light' | 'dark';
  onChangeTheme: (theme: 'light' | 'dark') => void;
  showWorkflowStrip: boolean;
  onChangeShowWorkflowStrip: (show: boolean) => void;
  defaultView: WorkspaceView;
  onChangeDefaultView: (view: WorkspaceView) => void;
  sidebarCollapsed: boolean;
  onChangeSidebarCollapsed: (collapsed: boolean) => void;
  consoleOpen: boolean;
  onChangeConsoleOpen: (open: boolean) => void;
  sidebarWidth: number;
  onChangeSidebarWidth: (w: number) => void;
  inspectorWidth: number;
  onChangeInspectorWidth: (w: number) => void;
  consoleHeight: number;
  onChangeConsoleHeight: (h: number) => void;
  datasets: Dataset[];
  dataset: Dataset;
  onSelectDataset: (id: string) => void;
  activeChannel: string;
  pipeline: PipelineConfig | undefined;
  detectorParams: DetectorParams;
  deploymentSpec: DeploymentSpec;
  onApplyStagedSettings: (
    nextDetector: DetectorParams,
    nextSpecMeta: Pick<DeploymentSpec, 'name' | 'serviceSlug' | 'samplingRateHz' | 'batchWindow'>
  ) => void;
  onSaveConfiguration: () => void;
  savedSettingsAt: string | null;
  previousSettings: SettingsSnapshot | null;
  onRestorePrevious: () => void;
  onResetDefaults: () => void;
  detectionOutput: DetectionRunOutput;
  validationIssues: ValidationIssue[];
  onExportProjectJson: () => void;
  onResetWorkspace: () => void;
  widthPx?: number;
}

const SettingRow: React.FC<{
  label: string;
  hint?: string;
  htmlFor?: string;
  children: React.ReactNode;
  inline?: boolean;
}> = ({ label, hint, htmlFor, children, inline = false }) => (
  <div
    className={cn(
      'py-2 first:pt-0 last:pb-0',
      inline ? 'flex items-center justify-between gap-3' : 'space-y-1.5'
    )}
  >
    <div className="min-w-0">
      <label htmlFor={htmlFor} className="block text-[11px] font-medium text-ink">
        {label}
      </label>
      {hint && <p className="text-[10px] leading-snug text-ink-subtle mt-0.5">{hint}</p>}
    </div>
    <div className={inline ? 'shrink-0' : undefined}>{children}</div>
  </div>
);

export const RightInspector: React.FC<RightInspectorProps> = ({
  open,
  onClose,
  theme,
  onChangeTheme,
  showWorkflowStrip,
  onChangeShowWorkflowStrip,
  defaultView,
  onChangeDefaultView,
  sidebarCollapsed,
  onChangeSidebarCollapsed,
  consoleOpen,
  onChangeConsoleOpen,
  sidebarWidth,
  onChangeSidebarWidth,
  inspectorWidth,
  onChangeInspectorWidth,
  consoleHeight,
  onChangeConsoleHeight,
  datasets,
  dataset,
  onSelectDataset,
  activeChannel,
  pipeline,
  detectorParams,
  deploymentSpec,
  onApplyStagedSettings,
  onSaveConfiguration,
  savedSettingsAt,
  previousSettings,
  onRestorePrevious,
  onResetDefaults,
  detectionOutput,
  validationIssues,
  onExportProjectJson,
  onResetWorkspace,
  widthPx = 304,
}) => {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<CategoryId, boolean>>(loadExpandedState);
  const [draftDetector, setDraftDetector] = useState<DetectorParams>(detectorParams);
  const [draftSpecMeta, setDraftSpecMeta] = useState(() => ({
    name: deploymentSpec.name,
    serviceSlug: deploymentSpec.serviceSlug,
    samplingRateHz: deploymentSpec.samplingRateHz,
    batchWindow: deploymentSpec.batchWindow,
  }));
  const [confirmMode, setConfirmMode] = useState<null | 'defaults' | 'workspace'>(null);

  // Sync draft when committed upstream props change (e.g., dataset switch, restore, reset)
  useEffect(() => {
    setDraftDetector(detectorParams);
  }, [detectorParams]);

  useEffect(() => {
    setDraftSpecMeta({
      name: deploymentSpec.name,
      serviceSlug: deploymentSpec.serviceSlug,
      samplingRateHz: deploymentSpec.samplingRateHz,
      batchWindow: deploymentSpec.batchWindow,
    });
  }, [
    deploymentSpec.name,
    deploymentSpec.serviceSlug,
    deploymentSpec.samplingRateHz,
    deploymentSpec.batchWindow,
  ]);

  useEffect(() => {
    try {
      window.localStorage.setItem(EXPAND_STATE_KEY, JSON.stringify(expanded));
    } catch {
      // ignore storage errors
    }
  }, [expanded]);

  const chMeta =
    dataset.channels.find((c) => c.key === activeChannel) ?? dataset.channels[0];
  const draftChMeta =
    dataset.channels.find((c) => c.key === draftDetector.channel) ?? chMeta;

  const stats = useMemo(
    () => computeSummaryStats(dataset.data[chMeta.key] ?? [], dataset.sampleRateHz),
    [dataset, chMeta.key]
  );

  const hasUnsavedChanges = useMemo(
    () =>
      !sameDetectorParams(draftDetector, detectorParams) ||
      !sameSpecMeta(draftSpecMeta, deploymentSpec),
    [draftDetector, detectorParams, draftSpecMeta, deploymentSpec]
  );

  const visibleCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return CATEGORIES;
    return CATEGORIES.filter(
      (cat) =>
        cat.title.toLowerCase().includes(q) ||
        cat.description.toLowerCase().includes(q) ||
        cat.keywords.some((k) => k.includes(q))
    );
  }, [search]);

  const allExpanded = visibleCategories.every((c) => expanded[c.id]);

  const toggleAll = () => {
    const nextVal = !allExpanded;
    setExpanded((prev) => {
      const next = { ...prev };
      for (const c of visibleCategories) next[c.id] = nextVal;
      return next;
    });
  };

  const toggleCategory = (id: CategoryId) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (!open) return null;

  const errorCount = validationIssues.filter((i) => i.severity === 'error').length;
  const warnCount = validationIssues.filter((i) => i.severity === 'warning').length;
  const activeMethod = draftDetector.method;
  const methodUsesWindow =
    activeMethod === 'rolling_zscore' ||
    activeMethod === 'moving_deviation' ||
    activeMethod === 'reconstruction_error';
  const methodUsesContamination =
    activeMethod === 'isolation_forest' || activeMethod === 'reconstruction_error';
  const methodUsesSensitivity =
    activeMethod !== 'threshold' && activeMethod !== 'isolation_forest';

  const handleApply = () => {
    onApplyStagedSettings(draftDetector, draftSpecMeta);
  };

  const handleCancelDraft = () => {
    setDraftDetector(detectorParams);
    setDraftSpecMeta({
      name: deploymentSpec.name,
      serviceSlug: deploymentSpec.serviceSlug,
      samplingRateHz: deploymentSpec.samplingRateHz,
      batchWindow: deploymentSpec.batchWindow,
    });
  };

  const isCategoryOpen = (id: CategoryId) =>
    search.trim().length > 0 ? true : expanded[id];

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-black/25 backdrop-blur-[1px] xl:hidden anim-fade"
      />
      <aside
        aria-label="Workspace settings"
        style={{ width: `${widthPx}px` }}
        className="fixed inset-y-0 right-0 z-40 flex max-w-[92vw] flex-col border-l border-line/80 bg-canvas shadow-2xl xl:shadow-none xl:static xl:z-auto xl:h-full shrink-0 anim-slide-right"
      >
      {/* Header */}
      <div className="flex h-12 items-center justify-between border-b border-line/80 bg-panel px-3.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold tracking-tight text-ink">Settings</span>
          {hasUnsavedChanges && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-warn/12 px-1.5 py-0.5 text-[10px] font-medium text-warn"
              title="Detector or template changes require clicking Apply Changes"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-warn" />
              Unsaved
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink cursor-pointer tap-press"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Compact Search + Expand/Collapse All */}
      <div className="border-b border-line/70 bg-panel/70 px-3 py-2.5 space-y-2 shrink-0">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-subtle" />
          <input
            type="text"
            role="searchbox"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search settings..."
            aria-label="Search settings"
            className="h-8 w-full rounded-lg border border-line bg-surface/70 pl-8 pr-7 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:bg-panel focus:outline-none transition-colors"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear settings search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-subtle hover:text-ink cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="flex items-center justify-between text-[10px] text-ink-subtle px-0.5">
          <span className="tabular-nums">
            {visibleCategories.length} {visibleCategories.length === 1 ? 'section' : 'sections'}
          </span>
          {visibleCategories.length > 0 && !search.trim() && (
            <button
              type="button"
              onClick={toggleAll}
              className="font-medium text-accent hover:text-accent-hover cursor-pointer tap-press"
            >
              {allExpanded ? 'Collapse All' : 'Expand All'}
            </button>
          )}
        </div>
      </div>

      {/* Grouped Progressive Disclosure Categories */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2">
        {visibleCategories.length === 0 ? (
          <div className="py-10 text-center space-y-1">
            <p className="text-xs font-medium text-ink">No matching settings</p>
            <p className="text-[11px] text-ink-subtle">Try “theme”, “window”, “trees”, or “slug”.</p>
          </div>
        ) : (
          visibleCategories.map((cat) => {
            const Icon = cat.icon;
            const isOpen = isCategoryOpen(cat.id);
            const isStagedDirty =
              (cat.id === 'detection' &&
                (draftDetector.method !== detectorParams.method ||
                  draftDetector.channel !== detectorParams.channel ||
                  draftDetector.sensitivity !== detectorParams.sensitivity ||
                  draftDetector.lowerThreshold !== detectorParams.lowerThreshold ||
                  draftDetector.upperThreshold !== detectorParams.upperThreshold)) ||
              (cat.id === 'advanced' &&
                (draftDetector.windowSize !== detectorParams.windowSize ||
                  draftDetector.contamination !== detectorParams.contamination ||
                  draftDetector.minCollectiveLength !== detectorParams.minCollectiveLength ||
                  draftDetector.numTrees !== detectorParams.numTrees ||
                  draftDetector.subSampleSize !== detectorParams.subSampleSize)) ||
              (cat.id === 'deployment' && !sameSpecMeta(draftSpecMeta, deploymentSpec));

            return (
              <section
                key={cat.id}
                aria-label={cat.title}
                className="rounded-xl border border-line/80 bg-panel overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-surface/40 cursor-pointer tap-press"
                >
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-surface text-ink-muted shrink-0">
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-ink truncate">{cat.title}</span>
                      {isStagedDirty && (
                        <span
                          aria-label="Unsaved changes in section"
                          className="h-1.5 w-1.5 rounded-full bg-warn shrink-0"
                        />
                      )}
                    </div>
                    <p className="text-[10px] text-ink-subtle truncate">{cat.description}</p>
                  </div>
                  <span className="text-ink-subtle shrink-0">
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-line/70 px-3 py-2.5 divide-y divide-line/60 anim-panel-body">
                    {cat.id === 'general' && (
                      <>
                        <SettingRow
                          label="Appearance"
                          hint="Applies immediately across all charts"
                        >
                          <SegmentedTabs
                            value={theme}
                            onChange={onChangeTheme}
                            items={[
                              { value: 'light', label: 'Light' },
                              { value: 'dark', label: 'Dark' },
                            ]}
                            className="w-full grid grid-cols-2"
                          />
                        </SettingRow>

                        <SettingRow
                          label="Guided Workflow Bar"
                          hint="Quick 6-step bar beneath toolbar"
                          htmlFor="set-workflow"
                          inline
                        >
                          <Switch
                            id="set-workflow"
                            label="Show guided workflow bar"
                            checked={showWorkflowStrip}
                            onChange={onChangeShowWorkflowStrip}
                          />
                        </SettingRow>

                        <SettingRow
                          label="Startup View"
                          hint="Workspace opened on page reload"
                          htmlFor="set-default-view"
                        >
                          <Select
                            id="set-default-view"
                            value={defaultView}
                            onChange={(e) => onChangeDefaultView(e.target.value as WorkspaceView)}
                            className="h-7"
                          >
                            {WORKSPACE_NAV.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.label}
                              </option>
                            ))}
                          </Select>
                        </SettingRow>
                      </>
                    )}

                    {cat.id === 'interface' && (
                      <>
                        <SettingRow
                          label="Compact Navigation Rail"
                          hint="Collapse sidebar to icons only ([)"
                          htmlFor="set-rail"
                          inline
                        >
                          <Switch
                            id="set-rail"
                            label="Compact navigation rail"
                            checked={sidebarCollapsed}
                            onChange={onChangeSidebarCollapsed}
                          />
                        </SettingRow>

                        <SettingRow
                          label="Bottom Diagnostics Console"
                          hint="Events, log & validation drawer (`)"
                          htmlFor="set-console"
                          inline
                        >
                          <Switch
                            id="set-console"
                            label="Bottom diagnostics console"
                            checked={consoleOpen}
                            onChange={onChangeConsoleOpen}
                          />
                        </SettingRow>

                        <SettingRow
                          label="Sidebar Width"
                          hint="180–340 px · default 224 px"
                          htmlFor="set-sidebar-w"
                        >
                          <SettingsSlider
                            id="set-sidebar-w"
                            min={180}
                            max={340}
                            step={4}
                            value={sidebarWidth}
                            onChange={onChangeSidebarWidth}
                            formatValue={(v) => `${v}px`}
                          />
                        </SettingRow>

                        <SettingRow
                          label="Settings Panel Width"
                          hint="240–400 px · default 304 px"
                          htmlFor="set-inspector-w"
                        >
                          <SettingsSlider
                            id="set-inspector-w"
                            min={240}
                            max={400}
                            step={4}
                            value={inspectorWidth}
                            onChange={onChangeInspectorWidth}
                            formatValue={(v) => `${v}px`}
                          />
                        </SettingRow>

                        <SettingRow
                          label="Console Height"
                          hint="140–380 px · default 192 px"
                          htmlFor="set-console-h"
                        >
                          <SettingsSlider
                            id="set-console-h"
                            min={140}
                            max={380}
                            step={8}
                            value={consoleHeight}
                            onChange={onChangeConsoleHeight}
                            formatValue={(v) => `${v}px`}
                          />
                        </SettingRow>
                      </>
                    )}

                    {cat.id === 'data' && (
                      <>
                        <SettingRow
                          label="Active Dataset"
                          hint={`${dataset.category} · ${dataset.sampleRateHz} Hz · ${dataset.timestamps.length} rows`}
                          htmlFor="set-dataset"
                        >
                          <Select
                            id="set-dataset"
                            value={dataset.id}
                            onChange={(e) => onSelectDataset(e.target.value)}
                            className="h-7"
                          >
                            {datasets.map((ds) => (
                              <option key={ds.id} value={ds.id}>
                                {ds.name}
                              </option>
                            ))}
                          </Select>
                        </SettingRow>

                        <div className="pt-2.5">
                          <div className="text-[11px] font-medium text-ink mb-1.5 truncate">
                            {chMeta.label} ({chMeta.unit})
                          </div>
                          <dl className="grid grid-cols-2 gap-y-1 text-[11px]">
                            <dt className="text-ink-subtle">Mean</dt>
                            <dd className="text-right font-mono tabular-nums text-ink">{formatNum(stats.mean)}</dd>
                            <dt className="text-ink-subtle">Std dev</dt>
                            <dd className="text-right font-mono tabular-nums text-ink">{formatNum(stats.std)}</dd>
                            <dt className="text-ink-subtle">RMS</dt>
                            <dd className="text-right font-mono tabular-nums text-ink">{formatNum(stats.rms)}</dd>
                            <dt className="text-ink-subtle">Dom. freq</dt>
                            <dd className="text-right font-mono tabular-nums text-accent">
                              {stats.dominantFrequencyHz !== null
                                ? `${stats.dominantFrequencyHz.toFixed(2)} Hz`
                                : '—'}
                            </dd>
                            <dt className="text-ink-subtle">Missing</dt>
                            <dd className="text-right font-mono tabular-nums text-ink">{stats.missingCount}</dd>
                            <dt className="text-ink-subtle">Labeled events</dt>
                            <dd className="text-right font-mono tabular-nums text-ink">
                              {dataset.groundTruth.length}
                            </dd>
                          </dl>
                        </div>
                      </>
                    )}

                    {cat.id === 'detection' && (
                      <>
                        <div className="pb-2 text-[10px] text-ink-subtle">
                          Staged — click <strong className="font-medium text-ink">Apply</strong> below to re-run detection.
                        </div>

                        <SettingRow
                          label="Algorithm"
                          hint={DETECTOR_META[draftDetector.method].isApproximation ? 'Lightweight browser approximation' : 'Exact browser-side computation'}
                          htmlFor="set-det-method"
                        >
                          <Select
                            id="set-det-method"
                            value={draftDetector.method}
                            onChange={(e) =>
                              setDraftDetector((prev) => ({
                                ...prev,
                                method: e.target.value as DetectorMethod,
                              }))
                            }
                            className="h-7"
                          >
                            {(Object.keys(DETECTOR_META) as DetectorMethod[]).map((m) => (
                              <option key={m} value={m}>
                                {DETECTOR_META[m].shortLabel}
                                {DETECTOR_META[m].isApproximation ? ' (approx.)' : ''}
                              </option>
                            ))}
                          </Select>
                        </SettingRow>

                        <SettingRow
                          label="Target Channel"
                          hint="Channel evaluated for anomalies"
                          htmlFor="set-det-channel"
                        >
                          <Select
                            id="set-det-channel"
                            value={draftDetector.channel}
                            onChange={(e) =>
                              setDraftDetector((prev) => ({ ...prev, channel: e.target.value }))
                            }
                            className="h-7"
                          >
                            {dataset.channels.map((ch) => (
                              <option key={ch.key} value={ch.key}>
                                {ch.label} ({ch.unit})
                              </option>
                            ))}
                          </Select>
                        </SettingRow>

                        {methodUsesSensitivity ? (
                          <SettingRow
                            label="Sensitivity"
                            hint={`Default ${DEFAULT_DETECTOR_PARAMS.sensitivity.toFixed(1)} · lower flags more events`}
                            htmlFor="set-det-sens"
                          >
                            <SettingsSlider
                              id="set-det-sens"
                              min={0.8}
                              max={5.0}
                              step={0.1}
                              value={draftDetector.sensitivity}
                              onChange={(v) =>
                                setDraftDetector((prev) => ({ ...prev, sensitivity: v }))
                              }
                              formatValue={(v) => v.toFixed(1)}
                            />
                          </SettingRow>
                        ) : (
                          <p className="py-2 text-[10px] text-ink-subtle">
                            Sensitivity does not apply to {DETECTOR_META[activeMethod].shortLabel}; configure limits or contamination instead.
                          </p>
                        )}

                        {activeMethod === 'threshold' && (
                          <div className="grid grid-cols-2 gap-2 py-2">
                            <div>
                              <label htmlFor="set-det-lo" className="block text-[10px] font-medium text-ink-muted">
                                Lower ({draftChMeta.unit})
                              </label>
                              <Input
                                id="set-det-lo"
                                type="number"
                                step={0.1}
                                value={draftDetector.lowerThreshold}
                                onChange={(e) =>
                                  setDraftDetector((prev) => ({
                                    ...prev,
                                    lowerThreshold: Number(e.target.value),
                                  }))
                                }
                                className="mt-1 h-7 font-mono tabular-nums"
                              />
                            </div>
                            <div>
                              <label htmlFor="set-det-hi" className="block text-[10px] font-medium text-ink-muted">
                                Upper ({draftChMeta.unit})
                              </label>
                              <Input
                                id="set-det-hi"
                                type="number"
                                step={0.1}
                                value={draftDetector.upperThreshold}
                                onChange={(e) =>
                                  setDraftDetector((prev) => ({
                                    ...prev,
                                    upperThreshold: Number(e.target.value),
                                  }))
                                }
                                className="mt-1 h-7 font-mono tabular-nums"
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between pt-2 text-[11px]">
                          <span className="text-ink-subtle">Last live run</span>
                          <span className="font-mono tabular-nums text-ink">
                            {detectionOutput.events.length} events · {detectionOutput.executionMs} ms
                          </span>
                        </div>
                      </>
                    )}

                    {cat.id === 'advanced' && (
                      <>
                        <SettingRow
                          label="Rolling Window"
                          hint={
                            methodUsesWindow
                              ? '5–200 samples · default 36'
                              : `Used by Rolling Z, MW Dev & Recon Error (inactive on ${DETECTOR_META[activeMethod].shortLabel})`
                          }
                          htmlFor="set-adv-win"
                        >
                          <SettingsSlider
                            id="set-adv-win"
                            min={5}
                            max={200}
                            step={1}
                            disabled={!methodUsesWindow}
                            value={draftDetector.windowSize}
                            onChange={(v) =>
                              setDraftDetector((prev) => ({ ...prev, windowSize: Math.round(v) }))
                            }
                            formatValue={(v) => `${v}`}
                          />
                        </SettingRow>

                        <SettingRow
                          label="Contamination Rate"
                          hint={
                            methodUsesContamination
                              ? '0.5–25.0% · default 4.0%'
                              : 'Used by Isolation Forest & Recon Error'
                          }
                          htmlFor="set-adv-contam"
                        >
                          <SettingsSlider
                            id="set-adv-contam"
                            min={0.005}
                            max={0.25}
                            step={0.005}
                            disabled={!methodUsesContamination}
                            value={draftDetector.contamination}
                            onChange={(v) =>
                              setDraftDetector((prev) => ({ ...prev, contamination: v }))
                            }
                            formatValue={(v) => `${(v * 100).toFixed(1)}%`}
                          />
                        </SettingRow>
                        {methodUsesContamination && draftDetector.contamination > 0.12 && (
                          <p className="py-1.5 text-[10px] text-warn">
                            Values above 12% may substantially increase false-positive alerts.
                          </p>
                        )}

                        <SettingRow
                          label="Min Collective Length"
                          hint="3–60 contiguous samples to label collective"
                          htmlFor="set-adv-coll"
                          inline
                        >
                          <Input
                            id="set-adv-coll"
                            type="number"
                            min={3}
                            max={60}
                            value={draftDetector.minCollectiveLength}
                            onChange={(e) =>
                              setDraftDetector((prev) => ({
                                ...prev,
                                minCollectiveLength: Math.max(
                                  3,
                                  Math.min(60, Number(e.target.value) || 6)
                                ),
                              }))
                            }
                            className="h-7 w-16 text-right font-mono tabular-nums"
                          />
                        </SettingRow>

                        <div className="pt-2 space-y-2">
                          <div className="text-[10px] font-medium uppercase tracking-wider text-ink-subtle">
                            Isolation Forest Engine
                          </div>
                          <SettingRow
                            label="Tree Count"
                            hint="12–80 trees · default 32 (higher uses more CPU)"
                            htmlFor="set-adv-trees"
                          >
                            <SettingsSlider
                              id="set-adv-trees"
                              min={12}
                              max={80}
                              step={4}
                              value={draftDetector.numTrees}
                              onChange={(v) =>
                                setDraftDetector((prev) => ({ ...prev, numTrees: Math.round(v) }))
                              }
                              formatValue={(v) => `${v}`}
                            />
                          </SettingRow>
                          {draftDetector.numTrees >= 64 && (
                            <p className="text-[10px] text-warn">
                              Higher tree counts improve stability but slow browser sweeps.
                            </p>
                          )}

                          <SettingRow
                            label="Subsample Size"
                            hint="16–512 samples · default 128"
                            htmlFor="set-adv-sub"
                            inline
                          >
                            <Input
                              id="set-adv-sub"
                              type="number"
                              min={16}
                              max={512}
                              step={16}
                              value={draftDetector.subSampleSize}
                              onChange={(e) =>
                                setDraftDetector((prev) => ({
                                  ...prev,
                                  subSampleSize: Math.max(
                                    16,
                                    Math.min(512, Number(e.target.value) || 128)
                                  ),
                                }))
                              }
                              className="h-7 w-20 text-right font-mono tabular-nums"
                            />
                          </SettingRow>
                        </div>
                      </>
                    )}

                    {cat.id === 'deployment' && (
                      <>
                        <div className="pb-2 text-[10px] text-ink-subtle">
                          Template specification only — no backend service is deployed.
                        </div>

                        <SettingRow label="Service Name" htmlFor="set-dep-name">
                          <Input
                            id="set-dep-name"
                            value={draftSpecMeta.name}
                            onChange={(e) =>
                              setDraftSpecMeta((prev) => ({ ...prev, name: e.target.value }))
                            }
                            className="h-7"
                          />
                        </SettingRow>

                        <SettingRow
                          label="Service Slug"
                          hint="Lowercase letters, digits & hyphens"
                          htmlFor="set-dep-slug"
                        >
                          <Input
                            id="set-dep-slug"
                            value={draftSpecMeta.serviceSlug}
                            onChange={(e) =>
                              setDraftSpecMeta((prev) => ({
                                ...prev,
                                serviceSlug: e.target.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9-]+/g, '-'),
                              }))
                            }
                            className="h-7 font-mono"
                          />
                        </SettingRow>

                        <div className="grid grid-cols-2 gap-2 py-2">
                          <div>
                            <label htmlFor="set-dep-fs" className="block text-[10px] font-medium text-ink-muted">
                              Sample Rate (Hz)
                            </label>
                            <Input
                              id="set-dep-fs"
                              type="number"
                              min={0.1}
                              step={0.5}
                              value={draftSpecMeta.samplingRateHz}
                              onChange={(e) =>
                                setDraftSpecMeta((prev) => ({
                                  ...prev,
                                  samplingRateHz: Math.max(0.1, Number(e.target.value) || 10),
                                }))
                              }
                              className="mt-1 h-7 font-mono tabular-nums"
                            />
                          </div>
                          <div>
                            <label htmlFor="set-dep-win" className="block text-[10px] font-medium text-ink-muted">
                              Batch Window
                            </label>
                            <Input
                              id="set-dep-win"
                              type="number"
                              min={8}
                              max={4096}
                              value={draftSpecMeta.batchWindow}
                              onChange={(e) =>
                                setDraftSpecMeta((prev) => ({
                                  ...prev,
                                  batchWindow: Math.max(
                                    8,
                                    Math.min(4096, Number(e.target.value) || 128)
                                  ),
                                }))
                              }
                              className="mt-1 h-7 font-mono tabular-nums"
                            />
                          </div>
                        </div>
                        <div className="pt-1.5 text-[10px] text-ink-subtle">
                          Default: {INITIAL_DEPLOYMENT_SPEC.samplingRateHz} Hz · window {INITIAL_DEPLOYMENT_SPEC.batchWindow}
                        </div>
                      </>
                    )}

                    {cat.id === 'storage' && (
                      <>
                        <div className="py-2 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
                            <GitBranch className="h-3 w-3 text-ink-subtle" />
                            <span className="truncate">
                              {pipeline ? pipeline.name : 'No pipeline selected'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-ink-subtle">Validation</span>
                            <span className="font-mono tabular-nums">
                              <span className={errorCount > 0 ? 'text-crit font-semibold' : 'text-good'}>
                                {errorCount} err
                              </span>
                              <span className="text-ink-subtle"> · </span>
                              <span className={warnCount > 0 ? 'text-warn font-medium' : 'text-ink-muted'}>
                                {warnCount} warn
                              </span>
                            </span>
                          </div>
                        </div>

                        <div className="py-2 space-y-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={onSaveConfiguration}
                            className="w-full justify-start"
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>Save Configuration Snapshot</span>
                          </Button>
                          {savedSettingsAt && (
                            <p className="text-[10px] text-ink-subtle px-0.5 tabular-nums">
                              Last saved snapshot: {new Date(savedSettingsAt).toLocaleTimeString()}
                            </p>
                          )}

                          <Button
                            variant="outline"
                            size="sm"
                            onClick={onRestorePrevious}
                            disabled={!previousSettings}
                            className="w-full justify-start"
                          >
                            <History className="h-3.5 w-3.5" />
                            <span>Restore Previous Settings</span>
                          </Button>

                          <Button
                            variant="outline"
                            size="sm"
                            onClick={onExportProjectJson}
                            className="w-full justify-start"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Export Project JSON</span>
                          </Button>
                        </div>

                        <div className="pt-2 space-y-1.5">
                          {confirmMode === 'defaults' ? (
                            <div className="rounded-lg border border-warn/40 bg-warn/8 p-2 space-y-2 anim-pop">
                              <p className="text-[11px] text-ink">
                                Reset detector, template & layout settings to defaults?
                              </p>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="default"
                                  onClick={() => {
                                    onResetDefaults();
                                    setConfirmMode(null);
                                  }}
                                  className="flex-1"
                                >
                                  Confirm Reset
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setConfirmMode(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmMode('defaults')}
                              className="w-full justify-start text-ink-muted"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Reset Settings to Defaults</span>
                            </Button>
                          )}

                          {confirmMode === 'workspace' ? (
                            <div className="rounded-lg border border-crit/40 bg-crit/8 p-2 space-y-2 anim-pop">
                              <p className="text-[11px] text-ink">
                                Erase saved datasets, pipelines & annotations?
                              </p>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  onClick={() => {
                                    onResetWorkspace();
                                    setConfirmMode(null);
                                  }}
                                  className="flex-1"
                                >
                                  Erase & Reset
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setConfirmMode(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmMode('workspace')}
                              className="w-full justify-start text-crit/90 hover:text-crit"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Reset Entire Workspace</span>
                            </Button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>

      {/* Persistent Staged Action Footer (appears cleanly when detector/template edits are pending) */}
      {hasUnsavedChanges && (
        <div className="border-t border-line bg-panel px-3 py-2.5 flex items-center justify-between gap-2 shrink-0 anim-panel-body">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleCancelDraft}
            className="text-ink-muted"
          >
            Cancel
          </Button>
          <Button variant="default" size="sm" onClick={handleApply}>
            Apply Changes
          </Button>
        </div>
      )}
      </aside>
    </>
  );
};
