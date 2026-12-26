import React, { useMemo, useRef, useState } from 'react';
import { Download, ShieldAlert, Table2, Trash2, Upload } from 'lucide-react';
import type { Dataset } from '../../types/workbench';
import { analyzeDataQuality, parseCsvToDataset, parseJsonToDataset } from '../../lib/quality';
import { Button } from '../ui/button';
import { DisclosurePanel } from '../ui/disclosure';
import { SectionHeader } from '../ui/primitives';
import { cn, csvEscape, downloadTextFile, formatNum, formatTimeShort } from '../../lib/utils';

interface DataExplorerViewProps {
  datasets: Dataset[];
  activeDataset: Dataset;
  onSelectDataset: (id: string) => void;
  onImportDataset: (ds: Dataset) => void;
  onDeleteDataset: (id: string) => void;
  onOpenWorkbench: () => void;
}

export const DataExplorerView: React.FC<DataExplorerViewProps> = ({
  datasets,
  activeDataset,
  onSelectDataset,
  onImportDataset,
  onDeleteDataset,
  onOpenWorkbench,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [previewPage, setPreviewPage] = useState(0);
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  const report = useMemo(() => analyzeDataQuality(activeDataset), [activeDataset]);

  const pageSize = 18;
  const rows = useMemo(() => {
    const out: Array<{ idx: number; ts: number; dt: number | null; isMissing: boolean; isDup: boolean }> = [];
    const seen = new Set<number>();
    for (let i = 0; i < activeDataset.timestamps.length; i++) {
      const ts = activeDataset.timestamps[i];
      const dt = i > 0 ? ts - activeDataset.timestamps[i - 1] : null;
      const isDup = seen.has(ts);
      seen.add(ts);
      const isMissing = activeDataset.channels.some((c) => {
        const v = activeDataset.data[c.key]?.[i];
        return v === null || v === undefined || !Number.isFinite(v);
      });
      if (!onlyFlagged || isMissing || isDup) {
        out.push({ idx: i, ts, dt, isMissing, isDup });
      }
    }
    return out;
  }, [activeDataset, onlyFlagged]);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(previewPage, totalPages - 1);
  const pageRows = rows.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = file.name.toLowerCase().endsWith('.json')
        ? parseJsonToDataset(file.name, text)
        : parseCsvToDataset(file.name, text);
      onImportDataset(parsed);
      setPreviewPage(0);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to parse file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleExportDatasetCsv = () => {
    const header = ['timestamp', ...activeDataset.channels.map((c) => c.key)].join(',');
    const body = activeDataset.timestamps.map((ts, i) =>
      [new Date(ts).toISOString(), ...activeDataset.channels.map((c) => csvEscape(activeDataset.data[c.key]?.[i] ?? ''))].join(',')
    );
    downloadTextFile(`${activeDataset.id}.csv`, [header, ...body].join('\n'), 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-4 anim-stagger">
      <SectionHeader
        title="Data Explorer"
        description="Inspect multi-source time-series schemas, import local CSV or JSON recordings, and audit missing values, duplicates, sampling jitter, and outliers."
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <Button variant="default" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" />
              <span>Import CSV / JSON</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={onOpenWorkbench}>
              Open in Workbench
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportDatasetCsv}>
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
          </>
        }
      />

      {importError && (
        <div role="alert" className="rounded-xl border border-crit/35 bg-crit/6 px-3.5 py-2.5 text-xs text-crit">
          Import failed: {importError}
        </div>
      )}

      {/* Dataset Catalog */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {datasets.map((ds) => {
          const active = ds.id === activeDataset.id;
          return (
            <div
              key={ds.id}
              className={cn(
                'flex flex-col rounded-xl border p-3.5 transition-all duration-150',
                active
                  ? 'border-accent/70 bg-accent-soft/45 ring-1 ring-accent/20'
                  : 'border-line/75 bg-panel hover:border-line-strong'
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSelectDataset(ds.id);
                    setPreviewPage(0);
                  }}
                  className="text-left min-w-0 flex-1 cursor-pointer"
                >
                  <div className="text-[10px] font-medium text-ink-subtle">
                    {ds.category} · {ds.source === 'imported' ? 'Local file' : 'Synthetic sample'}
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-ink truncate">{ds.name}</div>
                </button>
                {ds.source === 'imported' && (
                  <button
                    type="button"
                    aria-label={`Delete dataset ${ds.name}`}
                    title={`Delete dataset ${ds.name}`}
                    onClick={() => onDeleteDataset(ds.id)}
                    className="rounded-md p-1 text-ink-subtle hover:bg-surface hover:text-crit cursor-pointer tap-press"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[11px] text-ink-muted line-clamp-2 leading-relaxed">{ds.description}</p>
              <div className="mt-auto pt-2.5 font-mono text-[10px] text-ink-subtle tabular-nums">
                {ds.timestamps.length} rows · {ds.channels.length} ch · {ds.sampleRateHz} Hz
              </div>
            </div>
          );
        })}
      </div>

      {/* Unified Quality Summary Strip */}
      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 rounded-xl border border-line/75 bg-panel overflow-hidden divide-x divide-y divide-line/60 lg:divide-y-0">
        {[
          ['Rows', String(report.rowCount)],
          ['Completeness', `${report.completenessPct.toFixed(2)}%`],
          ['Missing Values', String(report.totalMissingValues)],
          ['Duplicate Timestamps', String(report.duplicateTimestampCount)],
          ['Irregular Intervals', String(report.irregularIntervalCount)],
          ['Nominal Interval', `${report.nominalIntervalMs.toFixed(1)} ms`],
        ].map(([label, val]) => (
          <div key={label} className="px-3.5 py-2.5">
            <dt className="text-[10px] text-ink-subtle">{label}</dt>
            <dd
              className={cn(
                'mt-0.5 font-mono text-sm font-semibold tabular-nums',
                (label === 'Duplicate Timestamps' && report.duplicateTimestampCount > 0) ||
                  (label === 'Missing Values' && report.totalMissingValues > 0)
                  ? 'text-warn'
                  : 'text-ink'
              )}
            >
              {val}
            </dd>
          </div>
        ))}
      </dl>

      {/* Diagnostics Findings — Collapsible */}
      {report.issues.length > 0 && (
        <DisclosurePanel
          title="Data Quality Diagnostics"
          subtitle={`${report.issues.length} findings`}
          icon={<ShieldAlert className="h-3.5 w-3.5 text-warn" />}
          defaultOpen
        >
          <div className="divide-y divide-line">
            {report.issues.map((issue, idx) => (
              <div key={`${issue.code}_${idx}`} className="flex items-baseline gap-3 py-1.5 text-xs">
                <span
                  className={cn(
                    'w-14 shrink-0 font-mono text-[11px] font-medium',
                    issue.severity === 'error'
                      ? 'text-crit'
                      : issue.severity === 'warning'
                      ? 'text-warn'
                      : 'text-accent'
                  )}
                >
                  {issue.severity}
                </span>
                <span className="font-mono text-[11px] text-ink-subtle w-32 shrink-0 truncate">
                  {issue.code}
                </span>
                <span className="text-ink-muted">{issue.message}</span>
              </div>
            ))}
          </div>
        </DisclosurePanel>
      )}

      {/* Channel Schema & Statistics Table */}
      <div className="rounded-xl border border-line/75 bg-panel overflow-hidden">
        <div className="border-b border-line/65 px-4 py-2.5 text-xs font-semibold text-ink">
          Channel Schema & Distribution Summary
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-surface text-ink-subtle border-b border-line">
              <tr>
                <th className="px-3 py-1.5 font-medium">Channel</th>
                <th className="px-3 py-1.5 font-medium">Key</th>
                <th className="px-3 py-1.5 font-medium">Unit</th>
                <th className="px-3 py-1.5 font-medium text-right">Missing</th>
                <th className="px-3 py-1.5 font-medium text-right">Min</th>
                <th className="px-3 py-1.5 font-medium text-right">Median</th>
                <th className="px-3 py-1.5 font-medium text-right">Mean</th>
                <th className="px-3 py-1.5 font-medium text-right">Std Dev</th>
                <th className="px-3 py-1.5 font-medium text-right">Max</th>
                <th className="px-3 py-1.5 font-medium text-right">IQR Outliers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {report.channelStats.map((st) => {
                const meta = activeDataset.channels.find((c) => c.key === st.key);
                return (
                  <tr key={st.key} className="hover:bg-surface/50">
                    <td className="px-3 py-1.5 font-medium text-ink whitespace-nowrap">{st.label}</td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-ink-muted whitespace-nowrap">{st.key}</td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-ink-subtle whitespace-nowrap">{meta?.unit ?? '—'}</td>
                    <td className={cn('px-3 py-1.5 font-mono tabular-nums text-right', st.missingCount > 0 ? 'text-warn font-medium' : 'text-ink-muted')}>
                      {st.missingCount}
                    </td>
                    <td className="px-3 py-1.5 font-mono tabular-nums text-right text-ink">{formatNum(st.min)}</td>
                    <td className="px-3 py-1.5 font-mono tabular-nums text-right text-ink">{formatNum(st.median)}</td>
                    <td className="px-3 py-1.5 font-mono tabular-nums text-right text-ink">{formatNum(st.mean)}</td>
                    <td className="px-3 py-1.5 font-mono tabular-nums text-right text-ink-muted">{formatNum(st.std)}</td>
                    <td className="px-3 py-1.5 font-mono tabular-nums text-right text-ink">{formatNum(st.max)}</td>
                    <td className="px-3 py-1.5 font-mono tabular-nums text-right text-ink-muted">{st.outlierCount}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Raw Sample Table — Collapsible */}
      <DisclosurePanel
        title="Raw Samples"
        subtitle={`${rows.length} rows`}
        icon={<Table2 className="h-3.5 w-3.5" />}
        defaultOpen={false}
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <label className="flex items-center gap-1.5 text-[11px] text-ink-muted cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyFlagged}
              onChange={(e) => {
                setOnlyFlagged(e.target.checked);
                setPreviewPage(0);
              }}
              className="accent-[var(--accent-main)]"
            />
            <span>Only missing / duplicate rows</span>
          </label>
          <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-ink-muted">
            <Button
              variant="outline"
              size="sm"
              disabled={safePage === 0}
              onClick={() => setPreviewPage((p) => Math.max(0, p - 1))}
            >
              Prev
            </Button>
            <span>
              {safePage + 1}/{totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPreviewPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="bg-surface text-ink-subtle border-b border-line">
              <tr>
                <th className="px-3 py-1 font-medium">#</th>
                <th className="px-3 py-1 font-medium">Timestamp (UTC)</th>
                <th className="px-3 py-1 font-medium text-right">Δt (ms)</th>
                {activeDataset.channels.map((c) => (
                  <th key={c.key} className="px-3 py-1 font-medium text-right whitespace-nowrap">
                    {c.label}
                  </th>
                ))}
                <th className="px-3 py-1 font-medium">Flag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line font-mono tabular-nums">
              {pageRows.map((row) => (
                <tr key={row.idx} className={cn(row.isDup || row.isMissing ? 'bg-warn/5' : 'hover:bg-surface/40')}>
                  <td className="px-3 py-1 text-ink-subtle">{row.idx}</td>
                  <td className="px-3 py-1 text-ink whitespace-nowrap">{formatTimeShort(row.ts)}</td>
                  <td className="px-3 py-1 text-right text-ink-muted">
                    {row.dt === null ? '—' : row.dt.toFixed(0)}
                  </td>
                  {activeDataset.channels.map((c) => {
                    const v = activeDataset.data[c.key]?.[row.idx];
                    return (
                      <td
                        key={c.key}
                        className={cn(
                          'px-3 py-1 text-right whitespace-nowrap',
                          v === null || v === undefined ? 'text-crit font-medium' : 'text-ink'
                        )}
                      >
                        {v === null || v === undefined ? 'null' : formatNum(v, 3)}
                      </td>
                    );
                  })}
                  <td className="px-3 py-1 font-sans text-[10px]">
                    {row.isDup ? (
                      <span className="text-crit font-medium">duplicate ts</span>
                    ) : row.isMissing ? (
                      <span className="text-warn font-medium">missing value</span>
                    ) : (
                      <span className="text-ink-subtle">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {pageRows.length === 0 && (
                <tr>
                  <td colSpan={activeDataset.channels.length + 4} className="px-3 py-6 text-center font-sans text-xs text-ink-subtle">
                    No rows match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </DisclosurePanel>
    </div>
  );
};
