import React from 'react';
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import type { AnomalyEvent, ConsoleEntry, ValidationIssue } from '../../types/workbench';
import { cn, formatNum, formatTimeShort } from '../../lib/utils';

export type ConsoleTab = 'logs' | 'events' | 'validation';

interface BottomConsoleProps {
  open: boolean;
  onToggleOpen: () => void;
  activeTab: ConsoleTab;
  onSelectTab: (tab: ConsoleTab) => void;
  logs: ConsoleEntry[];
  onClearLogs: () => void;
  events: AnomalyEvent[];
  validationIssues: ValidationIssue[];
  onJumpToEvent: (event: AnomalyEvent) => void;
  heightPx?: number;
}

export const BottomConsole: React.FC<BottomConsoleProps> = ({
  open,
  onToggleOpen,
  activeTab,
  onSelectTab,
  logs,
  onClearLogs,
  events,
  validationIssues,
  onJumpToEvent,
  heightPx = 192,
}) => {
  const errCount = validationIssues.filter((i) => i.severity === 'error').length;
  const warnCount = validationIssues.filter((i) => i.severity === 'warning').length;

  return (
    <section
      aria-label="Execution and diagnostics console"
      style={open ? { height: `${heightPx}px` } : undefined}
      className={cn(
        'border-t border-line/75 bg-panel shrink-0 flex flex-col',
        !open && 'h-9'
      )}
    >
      <div className="flex h-9 items-center justify-between border-b border-line/70 px-3 shrink-0 bg-panel">
        <div className="flex items-center gap-0.5 rounded-lg bg-surface p-0.5 border border-line/50" role="tablist">
          {(
            [
              { id: 'events', label: `Events (${events.length})` },
              { id: 'logs', label: `Log (${logs.length})` },
              {
                id: 'validation',
                label: `Validation (${errCount > 0 ? `${errCount} err` : `${warnCount} warn`})`,
              },
            ] as Array<{ id: ConsoleTab; label: string }>
          ).map((t) => {
            const active = open && activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  onSelectTab(t.id);
                  if (!open) onToggleOpen();
                }}
                className={cn(
                  'whitespace-nowrap shrink-0 rounded-[5px] px-2.5 py-0.5 text-[11px] font-medium transition-all duration-150 cursor-pointer',
                  active
                    ? 'bg-panel text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:shadow-none'
                    : 'text-ink-muted hover:text-ink'
                )}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          {open && activeTab === 'logs' && logs.length > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              aria-label="Clear execution log"
              title="Clear execution log"
              className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-ink-muted hover:bg-surface hover:text-ink cursor-pointer tap-press"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleOpen}
            aria-label={open ? 'Collapse console' : 'Expand console'}
            title={open ? 'Collapse console (`)' : 'Expand console (`)'}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink cursor-pointer tap-press"
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="flex-1 overflow-y-auto text-[11px] anim-panel-body">
          {activeTab === 'logs' && (
            <div className="divide-y divide-line font-mono">
              {logs.length === 0 ? (
                <p className="px-3 py-4 text-ink-subtle font-sans">
                  No execution entries yet. Run a pipeline or anomaly detector to record browser execution output.
                </p>
              ) : (
                logs.map((entry) => (
                  <div key={entry.id} className="flex items-baseline gap-3 px-3 py-1.5">
                    <span className="text-ink-subtle tabular-nums shrink-0">{entry.timestamp}</span>
                    <span
                      className={cn(
                        'w-12 shrink-0 font-medium',
                        entry.level === 'error'
                          ? 'text-crit'
                          : entry.level === 'warn'
                          ? 'text-warn'
                          : entry.level === 'success'
                          ? 'text-good'
                          : 'text-ink-muted'
                      )}
                    >
                      {entry.level}
                    </span>
                    <span className="w-24 shrink-0 truncate text-ink-muted">{entry.source}</span>
                    <span className="text-ink min-w-0 break-words">{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'events' && (
            <div className="overflow-x-auto">
              {events.length === 0 ? (
                <p className="px-3 py-4 text-ink-subtle">
                  No anomaly events detected under the active detector threshold.
                </p>
              ) : (
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 bg-surface text-ink-subtle border-b border-line">
                    <tr>
                      <th className="px-3 py-1 font-medium">Start</th>
                      <th className="px-3 py-1 font-medium">Channel</th>
                      <th className="px-3 py-1 font-medium">Type</th>
                      <th className="px-3 py-1 font-medium">Severity</th>
                      <th className="px-3 py-1 font-medium text-right">Peak Score</th>
                      <th className="px-3 py-1 font-medium">Method</th>
                      <th className="px-3 py-1 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {events.slice(0, 40).map((evt) => (
                      <tr
                        key={evt.id}
                        onClick={() => onJumpToEvent(evt)}
                        className="hover:bg-surface/70 cursor-pointer transition-colors"
                      >
                        <td className="px-3 py-1 font-mono tabular-nums text-ink-muted whitespace-nowrap">
                          {formatTimeShort(evt.startTimestamp)}
                        </td>
                        <td className="px-3 py-1 font-mono text-ink whitespace-nowrap">
                          {evt.channel}
                        </td>
                        <td className="px-3 py-1 text-ink-muted capitalize whitespace-nowrap">
                          {evt.kind}
                        </td>
                        <td
                          className={cn(
                            'px-3 py-1 font-medium capitalize whitespace-nowrap',
                            evt.severity === 'critical'
                              ? 'text-crit'
                              : evt.severity === 'high'
                              ? 'text-warn'
                              : 'text-ink-muted'
                          )}
                        >
                          {evt.severity}
                        </td>
                        <td className="px-3 py-1 font-mono tabular-nums text-right text-ink whitespace-nowrap">
                          {formatNum(evt.peakScore, 2)}
                        </td>
                        <td className="px-3 py-1 font-mono text-ink-muted whitespace-nowrap">
                          {evt.method}
                        </td>
                        <td className="px-3 py-1 text-ink-muted capitalize whitespace-nowrap">
                          {evt.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'validation' && (
            <div className="divide-y divide-line">
              {validationIssues.length === 0 ? (
                <p className="px-3 py-4 text-good font-medium">
                  All pipeline connections, parameters, and dataset checks passed without issues.
                </p>
              ) : (
                validationIssues.map((issue) => (
                  <div key={issue.id} className="flex items-baseline gap-3 px-3 py-1.5">
                    <span
                      className={cn(
                        'w-14 shrink-0 font-mono font-medium',
                        issue.severity === 'error'
                          ? 'text-crit'
                          : issue.severity === 'warning'
                          ? 'text-warn'
                          : 'text-accent'
                      )}
                    >
                      {issue.severity}
                    </span>
                    <span className="w-16 shrink-0 font-mono text-ink-subtle">{issue.source}</span>
                    <span className="text-ink">{issue.message}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
