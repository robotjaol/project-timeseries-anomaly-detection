import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Menu,
  Moon,
  PanelBottom,
  PanelLeft,
  Play,
  Route,
  Search,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type {
  AnomalyEvent,
  ConsoleEntry,
  Dataset,
  DeploymentSpec,
  DetectorParams,
  ExperimentRecord,
  InvestigationStatus,
  PipelineConfig,
  ProjectAnnotation,
  WorkspaceView,
} from './types/workbench';
import {
  createInitialDatasets,
  createInitialPipelines,
  DEFAULT_DETECTOR_PARAMS,
  INITIAL_DEPLOYMENT_SPEC,
} from './lib/datasets';
import { runAnomalyDetector } from './lib/anomaly';
import { executePipeline, validatePipeline } from './lib/pipeline';
import {
  clearPersistedState,
  loadPersistedState,
  savePersistedState,
  type SettingsSnapshot,
} from './lib/storage';
import { downloadTextFile, formatNowClock, makeId } from './lib/utils';
import { Sidebar } from './components/layout/Sidebar';
import { RightInspector } from './components/layout/RightInspector';
import { BottomConsole, type ConsoleTab } from './components/layout/BottomConsole';
import { CommandPalette } from './components/layout/CommandPalette';
import { WorkflowStrip } from './components/layout/WorkflowStrip';
import { SignalWorkbenchView } from './components/views/SignalWorkbenchView';
import { DataExplorerView } from './components/views/DataExplorerView';
import { PipelineDesignerView } from './components/views/PipelineDesignerView';
import { AnomalyStudioView } from './components/views/AnomalyStudioView';
import { ExperimentStudioView } from './components/views/ExperimentStudioView';
import { MultivariateView } from './components/views/MultivariateView';
import { RealTimeMonitorView } from './components/views/RealTimeMonitorView';
import { DeploymentStudioView } from './components/views/DeploymentStudioView';
import { Button } from './components/ui/button';
import { IconToggleButton } from './components/ui/disclosure';
import { BootSplash, ViewSkeleton } from './components/ui/loading';
import { BrandMark } from './components/ui/BrandMark';
import { WORKSPACE_NAV } from './components/layout/Sidebar';

export default function App() {
  const sampleDatasets = useMemo(() => createInitialDatasets(), []);
  const initialSaved = useMemo(() => loadPersistedState(), []);

  const [theme, setTheme] = useState<'light' | 'dark'>(
    initialSaved?.theme === 'dark' ? 'dark' : 'light'
  );
  const [defaultView, setDefaultView] = useState<WorkspaceView>(
    () => initialSaved?.defaultView ?? 'workbench'
  );
  const [activeView, setActiveView] = useState<WorkspaceView>(
    () => initialSaved?.defaultView ?? 'workbench'
  );
  const [previousSettings, setPreviousSettings] = useState<SettingsSnapshot | null>(
    () => initialSaved?.previousSettings ?? null
  );
  const [savedSettingsSnapshot, setSavedSettingsSnapshot] = useState<SettingsSnapshot | null>(
    () => initialSaved?.savedSettingsSnapshot ?? null
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('events');
  const [commandOpen, setCommandOpen] = useState(false);
  const [bootDone, setBootDone] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('autostart') === '1';
    } catch {
      return false;
    }
  });
  const [viewLoading, setViewLoading] = useState(false);

  const [showWorkflowStrip, setShowWorkflowStrip] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('siglab_workflow_strip') !== '0';
    } catch {
      return true;
    }
  });
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const v = Number(window.localStorage.getItem('siglab_sidebar_w'));
      return Number.isFinite(v) && v >= 180 && v <= 340 ? v : 224;
    } catch {
      return 224;
    }
  });
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    try {
      const v = Number(window.localStorage.getItem('siglab_inspector_w'));
      return Number.isFinite(v) && v >= 240 && v <= 400 ? v : 304;
    } catch {
      return 304;
    }
  });
  const [consoleHeight, setConsoleHeight] = useState<number>(() => {
    try {
      const v = Number(window.localStorage.getItem('siglab_console_h'));
      return Number.isFinite(v) && v >= 140 && v <= 380 ? v : 192;
    } catch {
      return 192;
    }
  });

  const [datasets, setDatasets] = useState<Dataset[]>(() => [
    ...sampleDatasets,
    ...(initialSaved?.customDatasets ?? []),
  ]);
  const [activeDatasetId, setActiveDatasetId] = useState<string>(
    initialSaved?.activeDatasetId ?? sampleDatasets[0].id
  );
  const [pipelines, setPipelines] = useState<PipelineConfig[]>(() =>
    initialSaved?.pipelines && initialSaved.pipelines.length > 0
      ? initialSaved.pipelines
      : createInitialPipelines()
  );
  const [activePipelineId, setActivePipelineId] = useState<string>(
    initialSaved?.activePipelineId ?? 'pipe_motor_bearing'
  );
  const [detectorParams, setDetectorParams] = useState<DetectorParams>(
    initialSaved?.detectorParams ?? DEFAULT_DETECTOR_PARAMS
  );
  const [experiments, setExperiments] = useState<ExperimentRecord[]>(
    initialSaved?.experiments ?? []
  );
  const [deployments, setDeployments] = useState<DeploymentSpec[]>(
    initialSaved?.deployments && initialSaved.deployments.length > 0
      ? initialSaved.deployments
      : [INITIAL_DEPLOYMENT_SPEC]
  );
  const [annotations, setAnnotations] = useState<ProjectAnnotation[]>(
    initialSaved?.annotations ?? [
      {
        id: 'ann_seed_1',
        datasetId: 'ds_industrial_motor',
        channel: 'vibration_rms',
        index: 620,
        timestamp: sampleDatasets[0].timestamps[620],
        text: 'Onset of elevated harmonic RMS consistent with bearing inner-race wear',
        createdAt: '2026-12-26T06:02:00.000Z',
      },
    ]
  );
  const [eventStatuses, setEventStatuses] = useState<
    Record<string, { status: InvestigationStatus; note?: string }>
  >(initialSaved?.eventStatuses ?? {});

  const [focusedEvent, setFocusedEvent] = useState<AnomalyEvent | null>(null);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([
    {
      id: makeId('log'),
      timestamp: formatNowClock(),
      level: 'info',
      source: 'workspace',
      message: 'Loaded Industrial Motor — Line 3 Drive (900 samples @ 10 Hz, 4 channels).',
    },
    {
      id: makeId('log'),
      timestamp: formatNowClock(),
      level: 'success',
      source: 'pipeline',
      message: 'Motor Bearing Fault Pipeline initialized and ready for local browser execution.',
    },
  ]);

  const appendLog = useCallback(
    (level: ConsoleEntry['level'], source: string, message: string) => {
      setConsoleLogs((prev) => [
        { id: makeId('log'), timestamp: formatNowClock(), level, source, message },
        ...prev.slice(0, 79),
      ]);
    },
    []
  );

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  // Persist layout ergonomics preferences
  useEffect(() => {
    try {
      window.localStorage.setItem('siglab_workflow_strip', showWorkflowStrip ? '1' : '0');
      window.localStorage.setItem('siglab_sidebar_w', String(sidebarWidth));
      window.localStorage.setItem('siglab_inspector_w', String(inspectorWidth));
      window.localStorage.setItem('siglab_console_h', String(consoleHeight));
    } catch {
      // ignore storage errors
    }
  }, [showWorkflowStrip, sidebarWidth, inspectorWidth, consoleHeight]);

  // Global keyboard shortcuts (Cmd/Ctrl+K, Cmd/Ctrl+,, 1-8 views, [ sidebar, ] inspector, ` console)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setInspectorOpen((o) => !o);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '[') {
        setSidebarCollapsed((c) => !c);
      } else if (e.key === ']') {
        setInspectorOpen((o) => !o);
      } else if (e.key === '`') {
        setConsoleOpen((o) => !o);
      } else if (e.key >= '1' && e.key <= '8') {
        const nav = WORKSPACE_NAV[Number(e.key) - 1];
        if (nav) setActiveView(nav.id);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const startResize = useCallback(
    (axis: 'sidebar' | 'inspector' | 'console', e: React.PointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const origSidebar = sidebarWidth;
      const origInspector = inspectorWidth;
      const origConsole = consoleHeight;

      const onMove = (ev: PointerEvent) => {
        if (axis === 'sidebar') {
          setSidebarWidth(Math.max(180, Math.min(340, origSidebar + (ev.clientX - startX))));
        } else if (axis === 'inspector') {
          setInspectorWidth(Math.max(240, Math.min(400, origInspector - (ev.clientX - startX))));
        } else {
          setConsoleHeight(Math.max(140, Math.min(380, origConsole - (ev.clientY - startY))));
        }
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [sidebarWidth, inspectorWidth, consoleHeight]
  );

  const activeDataset = useMemo(
    () => datasets.find((d) => d.id === activeDatasetId) ?? datasets[0],
    [datasets, activeDatasetId]
  );

  const activePipeline = useMemo(
    () => pipelines.find((p) => p.id === activePipelineId) ?? pipelines[0],
    [pipelines, activePipelineId]
  );

  // Keep detector channel valid when switching datasets
  const effectiveDetectorParams = useMemo<DetectorParams>(() => {
    if (activeDataset.channels.some((c) => c.key === detectorParams.channel)) {
      return detectorParams;
    }
    return { ...detectorParams, channel: activeDataset.channels[0]?.key ?? '' };
  }, [detectorParams, activeDataset]);

  // Live detection run in browser
  const detectionOutput = useMemo(() => {
    const chMeta =
      activeDataset.channels.find((c) => c.key === effectiveDetectorParams.channel) ??
      activeDataset.channels[0];
    return runAnomalyDetector(
      activeDataset.id,
      activeDataset.timestamps,
      activeDataset.data[chMeta.key] ?? [],
      effectiveDetectorParams,
      chMeta.unit,
      activeDataset.data
    );
  }, [activeDataset, effectiveDetectorParams]);

  // Merge persisted investigation statuses into computed events using stable signature key
  const mergedEvents = useMemo<AnomalyEvent[]>(
    () =>
      detectionOutput.events.map((evt) => {
        const sig = `${evt.datasetId}:${evt.channel}:${evt.method}:${evt.startIndex}`;
        const saved = eventStatuses[sig];
        return saved ? { ...evt, status: saved.status, note: saved.note } : evt;
      }),
    [detectionOutput.events, eventStatuses]
  );

  // Live validation + execution report for active pipeline
  const validationIssues = useMemo(
    () => (activePipeline ? validatePipeline(activePipeline, activeDataset) : []),
    [activePipeline, activeDataset]
  );

  const [pipelineExecution, setPipelineExecution] = useState(() =>
    executePipeline(
      initialSaved?.pipelines?.[0] ?? createInitialPipelines()[0],
      sampleDatasets[0],
      DEFAULT_DETECTOR_PARAMS
    )
  );

  // Persist user workbench state to localStorage
  useEffect(() => {
    savePersistedState({
      theme,
      activeProjectName: 'Motor Monitoring Project',
      activeDatasetId: activeDataset.id,
      activePipelineId: activePipeline?.id ?? '',
      customDatasets: datasets.filter((d) => d.source === 'imported'),
      pipelines,
      detectorParams: effectiveDetectorParams,
      experiments,
      deployments,
      annotations,
      eventStatuses,
      defaultView,
      previousSettings,
      savedSettingsSnapshot,
    });
  }, [
    theme,
    activeDataset.id,
    activePipeline?.id,
    datasets,
    pipelines,
    effectiveDetectorParams,
    experiments,
    deployments,
    annotations,
    eventStatuses,
    defaultView,
    previousSettings,
    savedSettingsSnapshot,
  ]);

  const handleRunPipeline = useCallback(() => {
    if (!activePipeline) return;
    const report = executePipeline(activePipeline, activeDataset, effectiveDetectorParams);
    setPipelineExecution(report);
    if (report.ok) {
      appendLog(
        'success',
        'pipeline',
        `Executed "${activePipeline.name}" (${report.nodeOrder.length} nodes, ${report.finalEvents.length} events) in ${report.totalMs} ms.`
      );
      setConsoleTab('logs');
    } else {
      const errs = report.issues.filter((i) => i.severity === 'error');
      appendLog(
        'error',
        'validation',
        `Pipeline blocked by ${errs.length} error(s): ${errs[0]?.message ?? 'Invalid DAG'}`
      );
      setConsoleTab('validation');
    }
    setConsoleOpen(true);
  }, [activePipeline, activeDataset, effectiveDetectorParams, appendLog]);

  const handleSelectDataset = useCallback(
    (id: string) => {
      const next = datasets.find((d) => d.id === id);
      if (!next) return;
      setViewLoading(true);
      setActiveDatasetId(id);
      setFocusedEvent(null);
      window.setTimeout(() => setViewLoading(false), 160);
      setDetectorParams((prev) => ({
        ...prev,
        channel: next.channels[0]?.key ?? prev.channel,
      }));
      if (activePipeline) {
        const rep = executePipeline(activePipeline, next, {
          ...effectiveDetectorParams,
          channel: next.channels[0]?.key ?? '',
        });
        setPipelineExecution(rep);
      }
      appendLog('info', 'data', `Switched dataset to "${next.name}" (${next.timestamps.length} rows).`);
    },
    [datasets, activePipeline, effectiveDetectorParams, appendLog]
  );

  const handleImportDataset = useCallback(
    (ds: Dataset) => {
      setDatasets((prev) => [ds, ...prev]);
      setActiveDatasetId(ds.id);
      setDetectorParams((prev) => ({ ...prev, channel: ds.channels[0]?.key ?? '' }));
      appendLog(
        'success',
        'import',
        `Imported "${ds.name}" (${ds.timestamps.length} rows, ${ds.channels.length} channels @ ${ds.sampleRateHz} Hz).`
      );
    },
    [appendLog]
  );

  const handleDeleteDataset = useCallback(
    (id: string) => {
      setDatasets((prev) => {
        const next = prev.filter((d) => d.id !== id);
        if (activeDatasetId === id && next[0]) setActiveDatasetId(next[0].id);
        return next;
      });
      appendLog('info', 'data', 'Removed imported local dataset.');
    },
    [activeDatasetId, appendLog]
  );

  const handleUpdatePipeline = useCallback((updated: PipelineConfig) => {
    setPipelines((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }, []);

  const handleAddPipeline = useCallback(
    (created: PipelineConfig) => {
      setPipelines((prev) => [...prev, created]);
      setActivePipelineId(created.id);
      const report = executePipeline(created, activeDataset, effectiveDetectorParams);
      setPipelineExecution(report);
      appendLog(
        'success',
        'pipeline',
        `Loaded & ran preset "${created.name}" (${report.nodeOrder.length} nodes, ${report.finalEvents.length} events) in ${report.totalMs} ms.`
      );
    },
    [activeDataset, effectiveDetectorParams, appendLog]
  );

  const handleDuplicatePipeline = useCallback(
    (pipe: PipelineConfig) => {
      const copy: PipelineConfig = {
        ...pipe,
        id: makeId('pipe'),
        name: `${pipe.name} (Copy)`,
        updatedAt: new Date().toISOString(),
      };
      setPipelines((prev) => [...prev, copy]);
      setActivePipelineId(copy.id);
      appendLog('info', 'pipeline', `Duplicated pipeline as "${copy.name}".`);
    },
    [appendLog]
  );

  const handleDeletePipeline = useCallback(
    (id: string) => {
      setPipelines((prev) => {
        if (prev.length <= 1) return prev;
        const next = prev.filter((p) => p.id !== id);
        if (activePipelineId === id) setActivePipelineId(next[0].id);
        return next;
      });
      appendLog('info', 'pipeline', 'Deleted saved pipeline configuration.');
    },
    [activePipelineId, appendLog]
  );

  const handleUpdateEventStatus = useCallback(
    (id: string, status: InvestigationStatus, note?: string) => {
      const evt = mergedEvents.find((e) => e.id === id);
      if (!evt) return;
      const sig = `${evt.datasetId}:${evt.channel}:${evt.method}:${evt.startIndex}`;
      setEventStatuses((prev) => ({ ...prev, [sig]: { status, note } }));
      appendLog('info', 'anomaly', `Updated event #${evt.startIndex} status → ${status}.`);
    },
    [mergedEvents, appendLog]
  );

  const handleAddAnnotation = useCallback(
    (channel: string, index: number, text: string) => {
      const ann: ProjectAnnotation = {
        id: makeId('ann'),
        datasetId: activeDataset.id,
        channel,
        index,
        timestamp: activeDataset.timestamps[index] ?? 0,
        text,
        createdAt: new Date().toISOString(),
      };
      setAnnotations((prev) => [ann, ...prev]);
      appendLog('info', 'workbench', `Added annotation at #${index} on ${channel}.`);
    },
    [activeDataset, appendLog]
  );

  const handleDeleteAnnotation = useCallback((id: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleSaveExperiment = useCallback(
    (exp: ExperimentRecord) => {
      setExperiments((prev) => [exp, ...prev]);
      appendLog(
        'success',
        'experiment',
        `Saved run "${exp.name}" (F1 ${(exp.metrics.f1 * 100).toFixed(1)}%, P ${(exp.metrics.precision * 100).toFixed(1)}%, R ${(exp.metrics.recall * 100).toFixed(1)}%).`
      );
    },
    [appendLog]
  );

  const handleDeleteExperiment = useCallback((id: string) => {
    setExperiments((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const handleExportProjectJson = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      activeDatasetId: activeDataset.id,
      pipelines,
      detectorParams: effectiveDetectorParams,
      experiments,
      deployments,
      annotations,
      customDatasets: datasets.filter((d) => d.source === 'imported'),
    };
    downloadTextFile(
      'siglab_project_workspace.json',
      JSON.stringify(payload, null, 2),
      'application/json'
    );
    appendLog('success', 'workspace', 'Exported project workspace JSON.');
  }, [activeDataset.id, pipelines, effectiveDetectorParams, experiments, deployments, annotations, datasets, appendLog]);

  const captureSettingsSnapshot = useCallback((): SettingsSnapshot => {
    const currentSpec = deployments[0] ?? INITIAL_DEPLOYMENT_SPEC;
    return {
      detectorParams: effectiveDetectorParams,
      deploymentSpec: {
        name: currentSpec.name,
        serviceSlug: currentSpec.serviceSlug,
        samplingRateHz: currentSpec.samplingRateHz,
        batchWindow: currentSpec.batchWindow,
      },
      theme,
      showWorkflowStrip,
      defaultView,
      sidebarWidth,
      inspectorWidth,
      consoleHeight,
      savedAt: new Date().toISOString(),
    };
  }, [
    deployments,
    effectiveDetectorParams,
    theme,
    showWorkflowStrip,
    defaultView,
    sidebarWidth,
    inspectorWidth,
    consoleHeight,
  ]);

  const handleApplyStagedSettings = useCallback(
    (
      nextDetector: DetectorParams,
      nextSpecMeta: Pick<DeploymentSpec, 'name' | 'serviceSlug' | 'samplingRateHz' | 'batchWindow'>
    ) => {
      setPreviousSettings(captureSettingsSnapshot());
      setDetectorParams(nextDetector);
      setDeployments((prev) => {
        const base = prev[0] ?? INITIAL_DEPLOYMENT_SPEC;
        return [{ ...base, ...nextSpecMeta, updatedAt: new Date().toISOString() }, ...prev.slice(1)];
      });
      appendLog(
        'success',
        'settings',
        `Applied detection (${nextDetector.method}, sens ${nextDetector.sensitivity.toFixed(1)}) and deployment template updates.`
      );
    },
    [captureSettingsSnapshot, appendLog]
  );

  const handleSaveConfiguration = useCallback(() => {
    const snap = captureSettingsSnapshot();
    setSavedSettingsSnapshot(snap);
    appendLog('success', 'settings', 'Saved local configuration snapshot.');
  }, [captureSettingsSnapshot, appendLog]);

  const handleRestorePrevious = useCallback(() => {
    if (!previousSettings) return;
    const current = captureSettingsSnapshot();
    const target = previousSettings;
    setPreviousSettings(current);
    setDetectorParams(target.detectorParams);
    setDeployments((prev) => {
      const base = prev[0] ?? INITIAL_DEPLOYMENT_SPEC;
      return [{ ...base, ...target.deploymentSpec, updatedAt: new Date().toISOString() }, ...prev.slice(1)];
    });
    setTheme(target.theme);
    setShowWorkflowStrip(target.showWorkflowStrip);
    setDefaultView(target.defaultView);
    setSidebarWidth(target.sidebarWidth);
    setInspectorWidth(target.inspectorWidth);
    setConsoleHeight(target.consoleHeight);
    appendLog('info', 'settings', 'Restored previous settings snapshot.');
  }, [previousSettings, captureSettingsSnapshot, appendLog]);

  const handleResetDefaults = useCallback(() => {
    setPreviousSettings(captureSettingsSnapshot());
    setDetectorParams(DEFAULT_DETECTOR_PARAMS);
    setDeployments((prev) => {
      const base = prev[0] ?? INITIAL_DEPLOYMENT_SPEC;
      return [
        {
          ...base,
          name: INITIAL_DEPLOYMENT_SPEC.name,
          serviceSlug: INITIAL_DEPLOYMENT_SPEC.serviceSlug,
          samplingRateHz: INITIAL_DEPLOYMENT_SPEC.samplingRateHz,
          batchWindow: INITIAL_DEPLOYMENT_SPEC.batchWindow,
          updatedAt: new Date().toISOString(),
        },
        ...prev.slice(1),
      ];
    });
    setTheme('light');
    setShowWorkflowStrip(true);
    setDefaultView('workbench');
    setSidebarWidth(224);
    setInspectorWidth(304);
    setConsoleHeight(192);
    appendLog('info', 'settings', 'Reset detector, template & layout settings to defaults.');
  }, [captureSettingsSnapshot, appendLog]);

  const handleResetWorkspace = useCallback(() => {
    clearPersistedState();
    try {
      window.localStorage.removeItem('siglab_settings_expanded_v1');
      window.localStorage.removeItem('siglab_workflow_strip');
      window.localStorage.removeItem('siglab_sidebar_w');
      window.localStorage.removeItem('siglab_inspector_w');
      window.localStorage.removeItem('siglab_console_h');
    } catch {
      // ignore storage errors
    }
    const freshDatasets = createInitialDatasets();
    const freshPipelines = createInitialPipelines();
    setDatasets(freshDatasets);
    setActiveDatasetId(freshDatasets[0].id);
    setPipelines(freshPipelines);
    setActivePipelineId(freshPipelines[0].id);
    setDetectorParams(DEFAULT_DETECTOR_PARAMS);
    setExperiments([]);
    setDeployments([INITIAL_DEPLOYMENT_SPEC]);
    setEventStatuses({});
    setTheme('light');
    setShowWorkflowStrip(true);
    setDefaultView('workbench');
    setSidebarWidth(224);
    setInspectorWidth(304);
    setConsoleHeight(192);
    setPreviousSettings(null);
    setSavedSettingsSnapshot(null);
    setPipelineExecution(executePipeline(freshPipelines[0], freshDatasets[0], DEFAULT_DETECTOR_PARAMS));
    appendLog('info', 'workspace', 'Reset workspace to default Industrial Motor example project.');
  }, [appendLog]);

  const errorIssueCount = validationIssues.filter((i) => i.severity === 'error').length;
  const openEventCount = mergedEvents.filter((e) => e.status === 'open').length;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-canvas text-ink">
      {/* Calm Apple-style Top Toolbar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-line/75 bg-panel/95 px-3 lg:px-4">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
          >
            <Menu className="h-4 w-4" />
          </button>
          <IconToggleButton
            active={!sidebarCollapsed}
            label={sidebarCollapsed ? 'Pin sidebar open ([)' : 'Auto-collapse sidebar ([)'}
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden lg:inline-flex"
          >
            <PanelLeft className="h-4 w-4" />
          </IconToggleButton>

          <div className="flex items-center gap-2 shrink-0 pl-0.5">
            <BrandMark className="h-5 w-5" />
            <span className="font-display text-sm font-semibold tracking-tight text-ink whitespace-nowrap">
              SigLab
            </span>
          </div>
          <span className="hidden sm:inline text-line-strong select-none">/</span>
          <span className="hidden sm:inline text-xs font-medium text-ink-muted whitespace-nowrap shrink-0">
            {WORKSPACE_NAV.find((n) => n.id === activeView)?.label}
          </span>
          <span className="hidden md:inline text-line-strong select-none">·</span>
          <span className="hidden md:inline text-xs text-ink-subtle truncate max-w-[240px]">
            {activeDataset.name}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <IconToggleButton
            active={showWorkflowStrip}
            label={showWorkflowStrip ? 'Hide guided workflow bar' : 'Show guided workflow bar'}
            onClick={() => setShowWorkflowStrip((s) => !s)}
          >
            <Route className="h-4 w-4" />
          </IconToggleButton>

          <IconToggleButton
            label="Search & commands (⌘K)"
            onClick={() => setCommandOpen(true)}
          >
            <Search className="h-4 w-4" />
          </IconToggleButton>

          <IconToggleButton
            active={consoleOpen}
            label={consoleOpen ? 'Collapse console' : 'Expand console'}
            onClick={() => setConsoleOpen((o) => !o)}
          >
            <PanelBottom className="h-4 w-4" />
          </IconToggleButton>

          <IconToggleButton
            active={inspectorOpen}
            label={inspectorOpen ? 'Hide settings (⌘,)' : 'Open settings (⌘,)'}
            onClick={() => setInspectorOpen((o) => !o)}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </IconToggleButton>

          <IconToggleButton
            label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </IconToggleButton>

          <div className="ml-1.5 pl-2 border-l border-line/80">
            <Button size="sm" onClick={handleRunPipeline}>
              <Play className="h-3.5 w-3.5" />
              <span>Run</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Main Multi-Panel Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <Sidebar
          activeView={activeView}
          onSelectView={setActiveView}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
          datasets={datasets}
          activeDatasetId={activeDataset.id}
          onSelectDataset={handleSelectDataset}
          pipelines={pipelines}
          activePipelineId={activePipeline?.id ?? ''}
          onSelectPipeline={setActivePipelineId}
          openEventCount={openEventCount}
          errorIssueCount={errorIssueCount}
          widthPx={sidebarWidth}
        />

        {!sidebarCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            onPointerDown={(e) => startResize('sidebar', e)}
            className="hidden lg:block w-1 -ml-0.5 z-20 cursor-col-resize bg-transparent hover:bg-accent/40 active:bg-accent/60 transition-colors shrink-0"
          />
        )}

        <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
          {showWorkflowStrip && (
            <WorkflowStrip
              activeView={activeView}
              onSelectView={setActiveView}
              onDismiss={() => setShowWorkflowStrip(false)}
            />
          )}

          <main className="flex-1 overflow-y-auto px-4 py-5 lg:px-6">
            {viewLoading ? (
              <ViewSkeleton />
            ) : (
            <div key={activeView} className="anim-view">
            {activeView === 'workbench' && (
              <SignalWorkbenchView
                dataset={activeDataset}
                theme={theme}
                activeChannel={effectiveDetectorParams.channel}
                onSelectChannel={(ch) => setDetectorParams((prev) => ({ ...prev, channel: ch }))}
                events={mergedEvents}
                annotations={annotations}
                onAddAnnotation={handleAddAnnotation}
                onDeleteAnnotation={handleDeleteAnnotation}
                focusedEvent={focusedEvent}
              />
            )}

            {activeView === 'explorer' && (
              <DataExplorerView
                datasets={datasets}
                activeDataset={activeDataset}
                onSelectDataset={handleSelectDataset}
                onImportDataset={handleImportDataset}
                onDeleteDataset={handleDeleteDataset}
                onOpenWorkbench={() => setActiveView('workbench')}
              />
            )}

            {activeView === 'pipeline' && activePipeline && (
              <PipelineDesignerView
                dataset={activeDataset}
                theme={theme}
                pipelines={pipelines}
                pipeline={activePipeline}
                executionReport={pipelineExecution}
                validationIssues={validationIssues}
                onSelectPipeline={setActivePipelineId}
                onUpdatePipeline={handleUpdatePipeline}
                onDuplicatePipeline={handleDuplicatePipeline}
                onDeletePipeline={handleDeletePipeline}
                onAddPipeline={handleAddPipeline}
                onRunPipeline={handleRunPipeline}
              />
            )}

            {activeView === 'anomaly' && (
              <AnomalyStudioView
                dataset={activeDataset}
                theme={theme}
                params={effectiveDetectorParams}
                onChangeParams={setDetectorParams}
                detectionOutput={detectionOutput}
                events={mergedEvents}
                onUpdateEventStatus={handleUpdateEventStatus}
                onInspectInWorkbench={(evt) => {
                  setFocusedEvent(evt);
                  setDetectorParams((prev) => ({ ...prev, channel: evt.channel }));
                  setActiveView('workbench');
                }}
              />
            )}

            {activeView === 'experiments' && (
              <ExperimentStudioView
                dataset={activeDataset}
                theme={theme}
                baseParams={effectiveDetectorParams}
                experiments={experiments}
                onSaveExperiment={handleSaveExperiment}
                onDeleteExperiment={handleDeleteExperiment}
              />
            )}

            {activeView === 'multivariate' && (
              <MultivariateView dataset={activeDataset} theme={theme} />
            )}

            {activeView === 'realtime' && <RealTimeMonitorView theme={theme} />}

            {activeView === 'deployment' && (
              <DeploymentStudioView
                spec={deployments[0]}
                pipeline={activePipeline}
                detectorParams={effectiveDetectorParams}
                onUpdateSpec={(next) => setDeployments([next])}
              />
            )}
            </div>
            )}
          </main>

          {consoleOpen && (
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize console"
              onPointerDown={(e) => startResize('console', e)}
              className="h-1 -mt-0.5 z-20 cursor-row-resize bg-transparent hover:bg-accent/40 active:bg-accent/60 transition-colors shrink-0"
            />
          )}

          <BottomConsole
            open={consoleOpen}
            onToggleOpen={() => setConsoleOpen((o) => !o)}
            activeTab={consoleTab}
            onSelectTab={setConsoleTab}
            logs={consoleLogs}
            onClearLogs={() => setConsoleLogs([])}
            events={mergedEvents}
            validationIssues={validationIssues}
            onJumpToEvent={(evt) => {
              setFocusedEvent(evt);
              setActiveView('anomaly');
            }}
            heightPx={consoleHeight}
          />
        </div>

        {inspectorOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize inspector"
            onPointerDown={(e) => startResize('inspector', e)}
            className="hidden xl:block w-1 -mr-0.5 z-20 cursor-col-resize bg-transparent hover:bg-accent/40 active:bg-accent/60 transition-colors shrink-0"
          />
        )}

        <RightInspector
          open={inspectorOpen}
          onClose={() => setInspectorOpen(false)}
          theme={theme}
          onChangeTheme={setTheme}
          showWorkflowStrip={showWorkflowStrip}
          onChangeShowWorkflowStrip={setShowWorkflowStrip}
          defaultView={defaultView}
          onChangeDefaultView={setDefaultView}
          sidebarCollapsed={sidebarCollapsed}
          onChangeSidebarCollapsed={setSidebarCollapsed}
          consoleOpen={consoleOpen}
          onChangeConsoleOpen={setConsoleOpen}
          sidebarWidth={sidebarWidth}
          onChangeSidebarWidth={setSidebarWidth}
          inspectorWidth={inspectorWidth}
          onChangeInspectorWidth={setInspectorWidth}
          consoleHeight={consoleHeight}
          onChangeConsoleHeight={setConsoleHeight}
          datasets={datasets}
          dataset={activeDataset}
          onSelectDataset={handleSelectDataset}
          activeChannel={effectiveDetectorParams.channel}
          pipeline={activePipeline}
          detectorParams={effectiveDetectorParams}
          deploymentSpec={deployments[0] ?? INITIAL_DEPLOYMENT_SPEC}
          onApplyStagedSettings={handleApplyStagedSettings}
          onSaveConfiguration={handleSaveConfiguration}
          savedSettingsAt={savedSettingsSnapshot?.savedAt ?? null}
          previousSettings={previousSettings}
          onRestorePrevious={handleRestorePrevious}
          onResetDefaults={handleResetDefaults}
          detectionOutput={detectionOutput}
          validationIssues={validationIssues}
          onExportProjectJson={handleExportProjectJson}
          onResetWorkspace={handleResetWorkspace}
          widthPx={inspectorWidth}
        />
      </div>

      {!bootDone && <BootSplash onDone={() => setBootDone(true)} />}

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        datasets={datasets}
        pipelines={pipelines}
        onNavigate={setActiveView}
        onSelectDataset={handleSelectDataset}
        onSelectPipeline={setActivePipelineId}
        onRunPipeline={handleRunPipeline}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenSettings={() => setInspectorOpen(true)}
      />
    </div>
  );
}
