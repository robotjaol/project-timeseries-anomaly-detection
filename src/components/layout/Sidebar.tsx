import React, { useState } from 'react';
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

  const groups: Array<'Workflow' | 'Analysis' | 'Operations'> = [
    'Workflow',
    'Analysis',
    'Operations',
  ];

  const renderContent = (isMobile: boolean) => {
    const isRail = collapsed && !isMobile;

    return (
      <div className="flex h-full flex-col bg-panel border-r border-line/80 select-none">
        {isMobile && (
          <div className="flex h-12 items-center justify-between border-b border-line/70 px-3.5 shrink-0">
            <span className="font-display text-sm font-semibold text-ink tracking-tight">
              SigLab
            </span>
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

        <div className={cn('flex-1 overflow-y-auto py-3 space-y-4', isRail ? 'px-1.5' : 'px-2.5')}>
          {groups.map((group) => (
            <div key={group}>
              {!isRail && (
                <div className="px-2 pb-1 text-[10px] font-medium text-ink-subtle tracking-wide">
                  {group}
                </div>
              )}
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
                      title={isRail ? item.label : undefined}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative flex w-full items-center gap-2.5 rounded-lg text-left tap-press cursor-pointer whitespace-nowrap',
                        isRail ? 'h-9 justify-center px-0' : 'px-2.5 py-1.5 text-xs',
                        active
                          ? 'bg-accent-soft text-accent font-medium'
                          : 'text-ink-muted hover:bg-surface hover:text-ink'
                      )}
                    >
                      <Icon className={cn('shrink-0', isRail ? 'h-4 w-4' : 'h-3.5 w-3.5')} />
                      {!isRail && (
                        <>
                          <span className="truncate flex-1">{item.label}</span>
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
                        </>
                      )}
                      {isRail && item.id === 'pipeline' && errorIssueCount > 0 && (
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

          {!isRail && (
            <>
              {/* Collapsible Datasets section */}
              <div className="border-t border-line/70 pt-3">
                <button
                  type="button"
                  onClick={() => setDatasetsOpen((o) => !o)}
                  aria-expanded={datasetsOpen}
                  className="flex w-full items-center justify-between px-2 pb-1.5 text-[11px] font-medium text-ink-subtle hover:text-ink cursor-pointer"
                >
                  <span className="flex items-center gap-1">
                    {datasetsOpen ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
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
              <div className="border-t border-line/70 pt-3">
                <button
                  type="button"
                  onClick={() => setPipelinesOpen((o) => !o)}
                  aria-expanded={pipelinesOpen}
                  className="flex w-full items-center justify-between px-2 pb-1.5 text-[11px] font-medium text-ink-subtle hover:text-ink cursor-pointer"
                >
                  <span className="flex items-center gap-1">
                    {pipelinesOpen ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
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
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        style={!collapsed ? { width: `${widthPx}px` } : undefined}
        className={cn(
          'hidden lg:block shrink-0 transition-[width] duration-150 ease-out h-full',
          collapsed && 'w-12'
        )}
      >
        {renderContent(false)}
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
