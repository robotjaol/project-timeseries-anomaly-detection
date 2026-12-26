import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Database,
  GitBranch,
  Grid,
  Radio,
  Rocket,
  X,
} from 'lucide-react';
import type { Dataset, PipelineConfig, WorkspaceView } from '../../types/workbench';
import { cn } from '../../lib/utils';
import { BrandMark } from '../ui/BrandMark';

export const WORKSPACE_NAV: Array<{
  id: WorkspaceView;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Workflow' | 'Analysis' | 'Operations';
}> = [
  { id: 'explorer', label: 'Data Explorer', shortLabel: 'Data', icon: Database, group: 'Workflow' },
  { id: 'workbench', label: 'Signal Workbench', shortLabel: 'Signals', icon: Activity, group: 'Workflow' },
  { id: 'pipeline', label: 'Pipeline Designer', shortLabel: 'Pipeline', icon: GitBranch, group: 'Workflow' },
  { id: 'anomaly', label: 'Anomaly Detection', shortLabel: 'Anomaly', icon: AlertTriangle, group: 'Analysis' },
  { id: 'experiments', label: 'Experiments', shortLabel: 'Experiments', icon: BarChart3, group: 'Analysis' },
  { id: 'multivariate', label: 'Multivariate', shortLabel: 'Multivariate', icon: Grid, group: 'Analysis' },
  { id: 'realtime', label: 'Real-Time Monitor', shortLabel: 'Live', icon: Radio, group: 'Operations' },
  { id: 'deployment', label: 'Deployment Studio', shortLabel: 'Deploy', icon: Rocket, group: 'Operations' },
];

interface SidebarProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  datasets: Dataset[];
  activeDatasetId: string;
  onSelectDataset: (id: string) => void;
  pipelines: PipelineConfig[];
  activePipelineId: string;
  onSelectPipeline: (id: string) => void;
  openEventCount: number;
  errorIssueCount: number;
  widthPx?: number;
}

const RAIL_WIDTH_PX = 52;

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  collapsed,
  mobileOpen,
  onCloseMobile,
  datasets,
  activeDatasetId,
  onSelectDataset,
  pipelines,
  activePipelineId,
  onSelectPipeline,
  openEventCount,
  errorIssueCount,
  widthPx = 224,
}) => {
  const [datasetsOpen, setDatasetsOpen] = useState(true);
  const [pipelinesOpen, setPipelinesOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const leaveTimerRef = useRef<number | null>(null);

  const clearLeaveTimer = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  useEffect(() => () => clearLeaveTimer(), []);

  // Reset transient hover state whenever sidebar is pinned open
  useEffect(() => {
    if (!collapsed) {
      clearLeaveTimer();
      setHovered(false);
    }
  }, [collapsed]);

  const handleMouseEnter = () => {
    if (!collapsed) return;
    clearLeaveTimer();
    setHovered(true);
  };

  const handleMouseLeave = () => {
    if (!collapsed) return;
    clearLeaveTimer();
    leaveTimerRef.current = window.setTimeout(() => {
      setHovered(false);
    }, 140);
  };

  const handleFocusCapture = () => {
    if (!collapsed) return;
    clearLeaveTimer();
    setHovered(true);
  };

  const handleBlurCapture = (e: React.FocusEvent<HTMLElement>) => {
    if (!collapsed) return;
    const next = e.relatedTarget as Node | null;
    if (!next || !e.currentTarget.contains(next)) {
      clearLeaveTimer();
      leaveTimerRef.current = window.setTimeout(() => {
        setHovered(false);
      }, 120);
    }
  };

  const groups: Array<'Workflow' | 'Analysis' | 'Operations'> = [
    'Workflow',
    'Analysis',
    'Operations',
  ];

  const isHoverExpanded = collapsed && hovered;
  const isDesktopExpanded = !collapsed || isHoverExpanded;

  const renderContent = (isMobile: boolean) => {
    const expanded = isMobile ? true : isDesktopExpanded;

    return (
      <div
        className={cn(
          'flex h-full flex-col border-r border-line/80 select-none overflow-hidden',
          isHoverExpanded
            ? 'bg-panel/95 backdrop-blur-md shadow-[10px_0_28px_-4px_rgba(0,0,0,0.10)] dark:bg-panel/95 dark:shadow-[10px_0_32px_-4px_rgba(0,0,0,0.45)]'
            : 'bg-panel'
        )}
      >
        {isMobile && (
          <div className="flex h-12 items-center justify-between border-b border-line/70 px-3.5 shrink-0">
            <div className="flex items-center gap-2">
              <BrandMark className="h-5 w-5" />
              <span className="font-display text-sm font-semibold text-ink tracking-tight">
                SigLab
              </span>
            </div>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto overflow-x-hidden no-scrollbar py-3 px-2 space-y-4">
          {groups.map((group) => (
            <div key={group}>
              <div
                aria-hidden={!expanded}
                className={cn(
                  'px-2 pb-1 text-[10px] font-medium text-ink-subtle tracking-wide whitespace-nowrap overflow-hidden sidebar-label',
                  expanded ? 'h-4 opacity-100 translate-x-0' : 'h-0 pb-0 opacity-0 -translate-x-1 pointer-events-none'
                )}
              >
                {group}
              </div>
              <nav className="space-y-1" aria-label={`${group} modules`}>
                {WORKSPACE_NAV.filter((item) => item.group === group).map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectView(item.id);
                        if (isMobile) onCloseMobile();
                      }}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative flex h-9 w-full items-center rounded-lg text-left tap-press cursor-pointer whitespace-nowrap overflow-hidden',
                        active
                          ? 'bg-accent-soft text-accent font-medium'
                          : 'text-ink-muted hover:bg-surface hover:text-ink'
                      )}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span
                        className={cn(
                          'flex flex-1 items-center justify-between gap-2 pr-2.5 text-xs min-w-0 sidebar-label',
                          expanded
                            ? 'opacity-100 translate-x-0'
                            : 'opacity-0 -translate-x-1.5 pointer-events-none'
                        )}
                      >
                        <span className="truncate">{item.label}</span>
                        {item.id === 'anomaly' && openEventCount > 0 && (
                          <span className="font-mono text-[10px] tabular-nums text-ink-subtle">
                            {openEventCount}
                          </span>
                        )}
                        {item.id === 'pipeline' && errorIssueCount > 0 && (
                          <span className="font-mono text-[10px] tabular-nums text-crit">
                            {errorIssueCount}
                          </span>
                        )}
                      </span>
                      {!expanded && item.id === 'pipeline' && errorIssueCount > 0 && (
                        <span
                          aria-hidden="true"
                          className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-crit"
                        />
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          ))}

          {/* Collapsible Datasets & Pipelines smoothly revealed when expanded */}
          <div
            aria-hidden={!expanded}
            className={cn(
              'space-y-4 overflow-hidden sidebar-label',
              expanded
                ? 'opacity-100 translate-x-0'
                : 'opacity-0 -translate-x-2 pointer-events-none max-h-0'
            )}
          >
            {/* Collapsible Datasets section */}
            <div className="border-t border-line/70 pt-3 px-0.5">
              <button
                type="button"
                tabIndex={expanded ? 0 : -1}
                onClick={() => setDatasetsOpen((o) => !o)}
                aria-expanded={datasetsOpen}
                className="flex w-full items-center justify-between px-2 pb-1.5 text-[11px] font-medium text-ink-subtle hover:text-ink cursor-pointer whitespace-nowrap"
              >
                <span className="flex items-center gap-1">
                  {datasetsOpen ? (
                    <ChevronDown className="h-3 w-3 shrink-0" />
                  ) : (
                    <ChevronRight className="h-3 w-3 shrink-0" />
                  )}
                  <span>Datasets</span>
                </span>
                <span className="font-mono text-[10px] tabular-nums">{datasets.length}</span>
              </button>
              {datasetsOpen && (
                <div className="space-y-0.5 anim-panel-body">
                  {datasets.map((ds) => {
                    const selected = ds.id === activeDatasetId;
                    return (
                      <button
                        key={ds.id}
                        type="button"
                        tabIndex={expanded ? 0 : -1}
                        onClick={() => {
                          onSelectDataset(ds.id);
                          if (isMobile) onCloseMobile();
                        }}
                        className={cn(
                          'flex w-full flex-col rounded-md px-2.5 py-1.5 text-left transition-colors cursor-pointer',
                          selected
                            ? 'bg-surface text-ink'
                            : 'text-ink-muted hover:bg-surface/60 hover:text-ink'
                        )}
                      >
                        <span className="truncate text-[11px] font-medium">{ds.name}</span>
                        <span className="font-mono text-[10px] text-ink-subtle tabular-nums">
                          {ds.channels.length} ch · {ds.sampleRateHz} Hz
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Collapsible Pipelines section */}
            <div className="border-t border-line/70 pt-3 px-0.5">
              <button
                type="button"
                tabIndex={expanded ? 0 : -1}
                onClick={() => setPipelinesOpen((o) => !o)}
                aria-expanded={pipelinesOpen}
                className="flex w-full items-center justify-between px-2 pb-1.5 text-[11px] font-medium text-ink-subtle hover:text-ink cursor-pointer whitespace-nowrap"
              >
                <span className="flex items-center gap-1">
                  {pipelinesOpen ? (
                    <ChevronDown className="h-3 w-3 shrink-0" />
                  ) : (
                    <ChevronRight className="h-3 w-3 shrink-0" />
                  )}
                  <span>Pipelines</span>
                </span>
                <span className="font-mono text-[10px] tabular-nums">{pipelines.length}</span>
              </button>
              {pipelinesOpen && (
                <div className="space-y-0.5 anim-panel-body">
                  {pipelines.map((p) => {
                    const selected = p.id === activePipelineId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        tabIndex={expanded ? 0 : -1}
                        onClick={() => {
                          onSelectPipeline(p.id);
                          onSelectView('pipeline');
                          if (isMobile) onCloseMobile();
                        }}
                        className={cn(
                          'flex w-full flex-col rounded-md px-2.5 py-1.5 text-left transition-colors cursor-pointer',
                          selected
                            ? 'bg-surface text-ink'
                            : 'text-ink-muted hover:bg-surface/60 hover:text-ink'
                        )}
                      >
                        <span className="truncate text-[11px] font-medium">{p.name}</span>
                        <span className="font-mono text-[10px] text-ink-subtle tabular-nums">
                          {p.nodes.length} nodes
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        style={{ width: collapsed ? `${RAIL_WIDTH_PX}px` : `${widthPx}px` }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
        data-expanded={isDesktopExpanded ? 'true' : 'false'}
        data-hover-expanded={isHoverExpanded ? 'true' : 'false'}
        className="relative hidden lg:block shrink-0 h-full sidebar-spring z-30"
      >
        <div
          style={{ width: isDesktopExpanded ? `${widthPx}px` : `${RAIL_WIDTH_PX}px` }}
          className={cn(
            'h-full sidebar-spring',
            collapsed && 'absolute inset-y-0 left-0 z-30'
          )}
        >
          {renderContent(false)}
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation backdrop"
            className="fixed inset-0 bg-black/35 cursor-pointer anim-fade"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full w-64 max-w-[82vw] anim-slide-left">{renderContent(true)}</div>
        </div>
      )}
    </>
  );
};

