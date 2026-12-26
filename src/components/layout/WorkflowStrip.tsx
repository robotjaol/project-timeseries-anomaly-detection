import React from 'react';
import { ChevronRight, X } from 'lucide-react';
import type { WorkspaceView } from '../../types/workbench';
import { cn } from '../../lib/utils';

interface WorkflowStepDef {
  id: WorkspaceView;
  num: number;
  label: string;
}

const WORKFLOW_STEPS: WorkflowStepDef[] = [
  { id: 'explorer', num: 1, label: 'Data' },
  { id: 'workbench', num: 2, label: 'Signals' },
  { id: 'pipeline', num: 3, label: 'Pipeline' },
  { id: 'anomaly', num: 4, label: 'Detect' },
  { id: 'experiments', num: 5, label: 'Evaluate' },
  { id: 'deployment', num: 6, label: 'Deploy' },
];

interface WorkflowStripProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  onDismiss: () => void;
}

export const WorkflowStrip: React.FC<WorkflowStripProps> = ({
  activeView,
  onSelectView,
  onDismiss,
}) => {
  const activeStepIdx = WORKFLOW_STEPS.findIndex((s) => s.id === activeView);

  return (
    <div className="flex items-center justify-between gap-2 border-b border-line/65 bg-canvas/85 px-4 lg:px-6 h-9 shrink-0 overflow-x-auto no-scrollbar anim-panel-body">
      <nav aria-label="Guided workflow" className="flex items-center gap-1 min-w-0">
        {WORKFLOW_STEPS.map((step, idx) => {
          const isActive = step.id === activeView;
          const isCompleted = activeStepIdx > -1 && idx < activeStepIdx;
          return (
            <React.Fragment key={step.id}>
              <button
                type="button"
                onClick={() => onSelectView(step.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer tap-press',
                  isActive
                    ? 'bg-panel text-ink shadow-[0_1px_2px_rgba(0,0,0,0.05)] dark:bg-surface dark:text-ink dark:shadow-none'
                    : isCompleted
                      ? 'text-ink-muted hover:text-ink'
                      : 'text-ink-subtle hover:text-ink'
                )}
              >
                <span
                  className={cn(
                    'tabular-nums text-[10px] font-semibold',
                    isActive
                      ? 'text-accent'
                      : isCompleted
                        ? 'text-good'
                        : 'text-ink-subtle/70'
                  )}
                >
                  {step.num}
                </span>
                <span>{step.label}</span>
              </button>
              {idx < WORKFLOW_STEPS.length - 1 && (
                <ChevronRight className="h-3 w-3 text-line-strong/80 shrink-0" />
              )}
            </React.Fragment>
          );
        })}
      </nav>
      <button
        type="button"
        onClick={onDismiss}
        title="Hide workflow bar"
        aria-label="Hide workflow bar"
        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-subtle hover:bg-surface hover:text-ink cursor-pointer tap-press shrink-0"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
};
