import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Dataset, PipelineConfig, WorkspaceView } from '../../types/workbench';
import { WORKSPACE_NAV } from './Sidebar';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  detail: string;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  datasets: Dataset[];
  pipelines: PipelineConfig[];
  onNavigate: (view: WorkspaceView) => void;
  onSelectDataset: (id: string) => void;
  onSelectPipeline: (id: string) => void;
  onRunPipeline: () => void;
  onToggleTheme: () => void;
  onOpenSettings?: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  datasets,
  pipelines,
  onNavigate,
  onSelectDataset,
  onSelectPipeline,
  onRunPipeline,
  onToggleTheme,
  onOpenSettings,
}) => {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      ...WORKSPACE_NAV.map((nav) => ({
        id: `nav_${nav.id}`,
        group: 'Views',
        label: nav.label,
        detail: nav.group,
        action: () => onNavigate(nav.id),
      })),
      ...datasets.map((ds) => ({
        id: `ds_${ds.id}`,
        group: 'Datasets',
        label: ds.name,
        detail: `${ds.category} · ${ds.sampleRateHz} Hz`,
        action: () => {
          onSelectDataset(ds.id);
          onNavigate('explorer');
        },
      })),
      ...pipelines.map((p) => ({
        id: `pipe_${p.id}`,
        group: 'Pipelines',
        label: p.name,
        detail: `${p.nodes.length} nodes`,
        action: () => {
          onSelectPipeline(p.id);
          onNavigate('pipeline');
        },
      })),
      {
        id: 'act_run',
        group: 'Actions',
        label: 'Run Active Pipeline',
        detail: 'Validate DAG & execute on current dataset',
        action: onRunPipeline,
      },
      {
        id: 'act_theme',
        group: 'Actions',
        label: 'Toggle Light / Dark Theme',
        detail: 'Switch workbench color mode',
        action: onToggleTheme,
      },
      ...(onOpenSettings
        ? [
            {
              id: 'act_settings',
              group: 'Actions',
              label: 'Open Settings (⌘,)',
              detail: 'Appearance, layout, detection, template & storage',
              action: onOpenSettings,
            },
          ]
        : []),
    ];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.detail.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q)
    );
  }, [datasets, pipelines, query, onNavigate, onSelectDataset, onSelectPipeline, onRunPipeline, onToggleTheme, onOpenSettings]);

  useEffect(() => {
    if (cursor >= items.length) setCursor(Math.max(0, items.length - 1));
  }, [items.length, cursor]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 backdrop-blur-[2px] pt-[12vh] px-4 anim-fade"
      role="dialog"
      aria-modal="true"
      aria-label="Global command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-line bg-panel shadow-2xl overflow-hidden anim-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <Search className="h-4 w-4 text-ink-subtle shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => Math.min(items.length - 1, c + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) => Math.max(0, c - 1));
              } else if (e.key === 'Enter' && items[cursor]) {
                e.preventDefault();
                items[cursor].action();
                onClose();
              }
            }}
            placeholder="Jump to view, dataset, pipeline, or command..."
            className="flex-1 bg-transparent text-xs text-ink placeholder:text-ink-subtle focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded p-1 text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto py-1">
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-ink-subtle">No matching commands.</p>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.action();
                  onClose();
                }}
                onMouseEnter={() => setCursor(idx)}
                className={`flex w-full items-center justify-between gap-4 px-3 py-2 text-left text-xs cursor-pointer ${
                  idx === cursor ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-surface'
                }`}
              >
                <div className="min-w-0">
                  <span className="font-medium truncate block">{item.label}</span>
                  <span className="text-[11px] text-ink-subtle truncate block">{item.detail}</span>
                </div>
                <span className="text-[10px] text-ink-subtle shrink-0">{item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
