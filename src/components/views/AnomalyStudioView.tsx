import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Maximize2, SlidersHorizontal } from 'lucide-react';
import {
  AnomalyEvent,
  Dataset,
  DetectionRunOutput,
  DetectorMethod,
  DetectorParams,
  InvestigationStatus,
} from '../../types/workbench';
import { DETECTOR_META } from '../../lib/anomaly';
import { EChartWrapper, getChartTheme } from '../EChartWrapper';
import { Button } from '../ui/button';
import { Input, Label, Select, SettingsSlider, Textarea } from '../ui/controls';
import { DisclosurePanel } from '../ui/disclosure';
import { ChartFocusModal } from '../ui/loading';
import { SectionHeader } from '../ui/primitives';
import { cn, formatNum, formatTimeAxis, formatTimeShort } from '../../lib/utils';

interface AnomalyStudioViewProps {
  dataset: Dataset;
  theme: 'light' | 'dark';
  params: DetectorParams;
  onChangeParams: (next: DetectorParams) => void;
  detectionOutput: DetectionRunOutput;
  events: AnomalyEvent[];
  onUpdateEventStatus: (id: string, status: InvestigationStatus, note?: string) => void;
  onInspectInWorkbench: (event: AnomalyEvent) => void;
}

const ALL_METHODS: DetectorMethod[] = [
  'rolling_zscore',
  'zscore',
  'iqr',
  'moving_deviation',
  'threshold',
  'mahalanobis',
  'isolation_forest',
  'reconstruction_error',
];

export const AnomalyStudioView: React.FC<AnomalyStudioViewProps> = ({
  dataset,
  theme,
  params,
  onChangeParams,
  detectionOutput,
  events,
  onUpdateEventStatus,
  onInspectInWorkbench,
}) => {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(events[0]?.id ?? null);
  const [statusFilter, setStatusFilter] = useState<'all' | InvestigationStatus>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'point' | 'contextual' | 'collective'>('all');
  const [noteDraft, setNoteDraft] = useState('');
  const [focusOpen, setFocusOpen] = useState(false);

  const tokens = useMemo(() => getChartTheme(theme), [theme]);
  const meta = DETECTOR_META[params.method];
  const chMeta = dataset.channels.find((c) => c.key === params.channel) ?? dataset.channels[0];

  const filteredEvents = useMemo(
    () =>
      events.filter(
        (e) =>
          (statusFilter === 'all' || e.status === statusFilter) &&
          (kindFilter === 'all' || e.kind === kindFilter)
      ),
    [events, statusFilter, kindFilter]
  );

  const selectedEvent =
    filteredEvents.find((e) => e.id === selectedEventId) ??
    events.find((e) => e.id === selectedEventId) ??
    filteredEvents[0] ??
    null;

  const timeLabels = useMemo(
    () => dataset.timestamps.map((t) => formatTimeAxis(t)),
    [dataset.timestamps]
  );

  const signalOption = useMemo<EChartsOption>(() => {
    const values = detectionOutput.points.map((p) => p.value);
    const pointMarkers = events
      .filter((e) => e.kind === 'point')
      .map((e) => ({
        value: [e.startIndex, e.peakValue],
        name: `Point · ${formatNum(e.peakScore, 2)}`,
      }));
    const ctxMarkers = events
      .filter((e) => e.kind === 'contextual')
      .map((e) => ({
        value: [e.startIndex, e.peakValue],
        name: `Contextual · ${formatNum(e.peakScore, 2)}`,
      }));
    const collectiveAreas: Array<[{ xAxis: number; itemStyle: { color: string } }, { xAxis: number }]> = events
      .filter((e) => e.kind === 'collective')
      .map((e) => [
        {
          xAxis: e.startIndex,
          itemStyle: { color: tokens.isDark ? 'rgba(251,113,133,0.19)' : 'rgba(190,18,60,0.11)' },
        },
        { xAxis: Math.min(values.length - 1, e.endIndex) },
      ]);

    const markLines =
      params.method === 'threshold'
        ? [
            { yAxis: params.upperThreshold, lineStyle: { color: tokens.crit, type: 'dashed' as const }, name: 'Upper' },
            { yAxis: params.lowerThreshold, lineStyle: { color: tokens.warn, type: 'dashed' as const }, name: 'Lower' },
          ]
        : [];

    return {
      animation: false,
      grid: { left: 50, right: 20, top: 54, bottom: 44 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: tokens.panel,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
      },
      legend: {
        top: 0,
        left: 0,
        textStyle: { color: tokens.muted, fontSize: 11 },
      },
      xAxis: {
        type: 'category',
        data: timeLabels,
        axisLine: { lineStyle: { color: tokens.axis } },
        axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
      },
      yAxis: {
        type: 'value',
        name: chMeta.unit,
        nameTextStyle: { color: tokens.muted, fontSize: 10 },
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
      },
      dataZoom: [
        { type: 'inside' },
        { type: 'slider', height: 16, bottom: 6, borderColor: tokens.border },
      ],
      series: [
        {
          name: chMeta.label,
          type: 'line',
          showSymbol: false,
          lineStyle: { width: 1.5, color: chMeta.color },
          itemStyle: { color: chMeta.color },
          data: values,
          markArea: { silent: true, data: collectiveAreas },
          markLine: markLines.length > 0 ? { symbol: 'none', data: markLines } : undefined,
        },
        {
          name: 'Point anomaly',
          type: 'scatter',
          symbolSize: 8,
          itemStyle: { color: tokens.accent },
          data: pointMarkers,
          z: 5,
        },
        {
          name: 'Contextual anomaly',
          type: 'scatter',
          symbolSize: 8,
          symbol: 'diamond',
          itemStyle: { color: tokens.warn },
          data: ctxMarkers,
          z: 5,
        },
      ],
    };
  }, [detectionOutput.points, events, params, chMeta, timeLabels, tokens]);

  const scoreOption = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 50, right: 56, top: 24, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tokens.panel,
      borderColor: tokens.border,
      textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
    },
    xAxis: {
      type: 'category',
      data: timeLabels,
      axisLine: { lineStyle: { color: tokens.axis } },
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    yAxis: {
      type: 'value',
      name: 'Score',
      nameTextStyle: { color: tokens.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: tokens.grid } },
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    dataZoom: [{ type: 'inside' }],
    series: [
      {
        name: 'Anomaly score',
        type: 'line',
        showSymbol: false,
        lineStyle: { width: 1.3, color: tokens.crit },
        areaStyle: { color: tokens.isDark ? 'rgba(251,113,133,0.12)' : 'rgba(190,18,60,0.07)' },
        data: detectionOutput.scores.map((s) => Number(s.toFixed(3))),
        markLine: {
          symbol: 'none',
          lineStyle: { type: 'dashed', color: tokens.warn, width: 1.4 },
          label: { formatter: `th ${formatNum(detectionOutput.threshold, 2)}`, fontSize: 10, color: tokens.warn },
          data: [{ yAxis: detectionOutput.threshold }],
        },
      },
    ],
  }), [detectionOutput, timeLabels, tokens]);

  const counts = useMemo(() => {
    const point = events.filter((e) => e.kind === 'point').length;
    const contextual = events.filter((e) => e.kind === 'contextual').length;
    const collective = events.filter((e) => e.kind === 'collective').length;
    return { point, contextual, collective };
  }, [events]);

  return (
    <div className="space-y-4 anim-stagger">
      <SectionHeader
        title="Anomaly Detection Studio"
        description={`${meta.label} · ${events.length} event${events.length === 1 ? '' : 's'} detected in ${detectionOutput.executionMs} ms (${meta.isApproximation ? 'browser-compatible approximation' : 'exact browser computation'})`}
      />

      {/* Detector Parameters Panel — Collapsible */}
      <DisclosurePanel
        title="Detector Settings"
        subtitle={`${meta.shortLabel} · ${chMeta.label} · Point ${counts.point} / Contextual ${counts.contextual} / Collective ${counts.collective}`}
        icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
        defaultOpen={false}
        bodyClassName="space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <Label htmlFor="det-method">Detection Algorithm</Label>
            <Select
              id="det-method"
              value={params.method}
              onChange={(e) => onChangeParams({ ...params, method: e.target.value as DetectorMethod })}
              className="mt-1"
            >
              {ALL_METHODS.map((m) => (
                <option key={m} value={m}>
                  {DETECTOR_META[m].label}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label htmlFor="det-channel">Target Channel</Label>
            <Select
              id="det-channel"
              value={params.channel}
              onChange={(e) => onChangeParams({ ...params, channel: e.target.value })}
              className="mt-1"
            >
              {dataset.channels.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label} ({c.unit})
                </option>
              ))}
            </Select>
          </div>

          {params.method !== 'threshold' && params.method !== 'isolation_forest' && (
            <div>
              <Label htmlFor="det-sens">Sensitivity</Label>
              <SettingsSlider
                id="det-sens"
                min={0.8}
                max={5.0}
                step={0.1}
                value={params.sensitivity}
                onChange={(v) => onChangeParams({ ...params, sensitivity: v })}
                formatValue={(v) => v.toFixed(1)}
                className="mt-2.5"
              />
            </div>
          )}

          {params.method === 'threshold' && (
            <>
              <div>
                <Label htmlFor="det-lo">Lower Limit ({chMeta.unit})</Label>
                <Input
                  id="det-lo"
                  type="number"
                  step={0.1}
                  value={params.lowerThreshold}
                  onChange={(e) => onChangeParams({ ...params, lowerThreshold: Number(e.target.value) })}
                  className="mt-1 font-mono tabular-nums"
                />
              </div>
              <div>
                <Label htmlFor="det-hi">Upper Limit ({chMeta.unit})</Label>
                <Input
                  id="det-hi"
                  type="number"
                  step={0.1}
                  value={params.upperThreshold}
                  onChange={(e) => onChangeParams({ ...params, upperThreshold: Number(e.target.value) })}
                  className="mt-1 font-mono tabular-nums"
                />
              </div>
            </>
          )}

          {(params.method === 'rolling_zscore' ||
            params.method === 'moving_deviation' ||
            params.method === 'reconstruction_error') && (
            <div>
              <Label htmlFor="det-win">Window Size (samples)</Label>
              <Input
                id="det-win"
                type="number"
                min={5}
                max={200}
                value={params.windowSize}
                onChange={(e) => onChangeParams({ ...params, windowSize: Math.max(5, Number(e.target.value) || 5) })}
                className="mt-1 font-mono tabular-nums"
              />
            </div>
          )}

          {(params.method === 'isolation_forest' || params.method === 'reconstruction_error') && (
            <div>
              <Label htmlFor="det-contam">Contamination</Label>
              <SettingsSlider
                id="det-contam"
                min={0.005}
                max={0.25}
                step={0.005}
                value={params.contamination}
                onChange={(v) => onChangeParams({ ...params, contamination: v })}
                formatValue={(v) => `${(v * 100).toFixed(1)}%`}
                className="mt-2.5"
              />
            </div>
          )}

          <div>
            <Label htmlFor="det-coll">Min Collective Length</Label>
            <Input
              id="det-coll"
              type="number"
              min={3}
              max={60}
              value={params.minCollectiveLength}
              onChange={(e) => onChangeParams({ ...params, minCollectiveLength: Math.max(3, Number(e.target.value) || 6) })}
              className="mt-1 font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-[11px] text-ink-muted">
          <span>{meta.note}</span>
          <span className="font-mono tabular-nums text-ink-subtle whitespace-nowrap">
            Point: {counts.point} · Contextual: {counts.contextual} · Collective: {counts.collective}
          </span>
        </div>
      </DisclosurePanel>

      {/* Synchronized Detection Overlay + Score Chart */}
      <div className="rounded-xl border border-line/75 bg-panel p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink">
            {chMeta.label} · {meta.shortLabel} Overlay
          </span>
          <button
            type="button"
            onClick={() => setFocusOpen(true)}
            title="Expand anomaly chart in focus mode"
            aria-label="Expand anomaly chart in focus mode"
            className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-subtle hover:bg-surface hover:text-ink cursor-pointer tap-press"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
        <EChartWrapper
          option={signalOption}
          group="anomaly_sync"
          testId="anomaly-signal-chart"
          style={{ height: 245 }}
        />
        <div className="border-t border-line pt-2">
          <div className="text-[11px] font-medium text-ink-muted mb-0.5">
            Computed Anomaly Score Timeline (dashed line = active threshold {formatNum(detectionOutput.threshold, 3)})
          </div>
          <EChartWrapper
            option={scoreOption}
            group="anomaly_sync"
            testId="anomaly-score-chart"
            style={{ height: 145 }}
          />
        </div>
      </div>

      {/* Event Explorer & Explanation Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 rounded-xl border border-line/75 bg-panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/65 px-4 py-2.5">
            <span className="text-xs font-semibold text-ink">
              Event Explorer ({filteredEvents.length} shown)
            </span>
            <div className="flex items-center gap-2">
              <Select
                aria-label="Filter anomaly type"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
                className="h-7 w-28"
              >
                <option value="all">All types</option>
                <option value="point">Point</option>
                <option value="contextual">Contextual</option>
                <option value="collective">Collective</option>
              </Select>
              <Select
                aria-label="Filter event status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="h-7 w-32"
              >
                <option value="all">All statuses</option>
                <option value="open">Open</option>
                <option value="investigating">Investigating</option>
                <option value="confirmed">Confirmed</option>
                <option value="dismissed">Dismissed</option>
              </Select>
            </div>
          </div>

          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="sticky top-0 bg-surface text-ink-subtle border-b border-line">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Window</th>
                  <th className="px-3 py-1.5 font-medium">Type</th>
                  <th className="px-3 py-1.5 font-medium">Severity</th>
                  <th className="px-3 py-1.5 font-medium text-right">Peak Value</th>
                  <th className="px-3 py-1.5 font-medium text-right">Peak Score</th>
                  <th className="px-3 py-1.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredEvents.map((evt) => {
                  const active = selectedEvent?.id === evt.id;
                  return (
                    <tr
                      key={evt.id}
                      onClick={() => {
                        setSelectedEventId(evt.id);
                        setNoteDraft(evt.note ?? '');
                      }}
                      className={cn(
                        'cursor-pointer transition-colors',
                        active ? 'bg-accent-soft/60' : 'hover:bg-surface/60'
                      )}
                    >
                      <td className="px-3 py-1.5 font-mono tabular-nums text-ink whitespace-nowrap">
                        {formatTimeShort(evt.startTimestamp)} (#{evt.startIndex}–{evt.endIndex})
                      </td>
                      <td className="px-3 py-1.5 capitalize text-ink-muted">{evt.kind}</td>
                      <td
                        className={cn(
                          'px-3 py-1.5 capitalize font-medium',
                          evt.severity === 'critical'
                            ? 'text-crit'
                            : evt.severity === 'high'
                            ? 'text-warn'
                            : 'text-ink-muted'
                        )}
                      >
                        {evt.severity}
                      </td>
                      <td className="px-3 py-1.5 font-mono tabular-nums text-right text-ink">
                        {formatNum(evt.peakValue, 3)}
                      </td>
                      <td className="px-3 py-1.5 font-mono tabular-nums text-right text-ink">
                        {formatNum(evt.peakScore, 2)}
                      </td>
                      <td className="px-3 py-1.5 capitalize text-ink-muted">{evt.status}</td>
                    </tr>
                  );
                })}
                {filteredEvents.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-xs text-ink-subtle">
                      No anomaly events match the current detector and filter settings.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Explanation Inspector */}
        <div className="lg:col-span-4 rounded-xl border border-line/75 bg-panel p-4 space-y-3">
          <div className="text-xs font-semibold text-ink">Event Explanation</div>
          {selectedEvent ? (
            <>
              <div className="space-y-1 text-xs">
                <div className="font-mono text-[11px] text-ink-subtle tabular-nums">
                  {formatTimeShort(selectedEvent.startTimestamp)} → {formatTimeShort(selectedEvent.endTimestamp)} · {selectedEvent.endIndex - selectedEvent.startIndex + 1} samples
                </div>
                <p className="text-ink leading-relaxed">{selectedEvent.explanation}</p>
              </div>

              <div className="space-y-2 border-t border-line pt-2.5">
                <Label htmlFor="evt-status">Investigation Status</Label>
                <Select
                  id="evt-status"
                  value={selectedEvent.status}
                  onChange={(e) =>
                    onUpdateEventStatus(
                      selectedEvent.id,
                      e.target.value as InvestigationStatus,
                      noteDraft || selectedEvent.note
                    )
                  }
                >
                  <option value="open">Open</option>
                  <option value="investigating">Investigating</option>
                  <option value="confirmed">Confirmed Fault</option>
                  <option value="dismissed">Dismissed / False Positive</option>
                </Select>

                <div>
                  <Label htmlFor="evt-note">Engineer Note</Label>
                  <Textarea
                    id="evt-note"
                    rows={2}
                    placeholder="Record root-cause hypothesis or maintenance action..."
                    value={noteDraft || selectedEvent.note || ''}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onUpdateEventStatus(selectedEvent.id, selectedEvent.status, noteDraft)}
                  >
                    Save Note
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onInspectInWorkbench(selectedEvent)}
                  >
                    Zoom in Workbench
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-ink-subtle py-4">
              Select a flagged event from the table to inspect why the algorithm triggered it.
            </p>
          )}
        </div>
      </div>

      <ChartFocusModal
        open={focusOpen}
        title={`${chMeta.label} — Anomaly Focus View`}
        subtitle={`${meta.label} · ${events.length} event${events.length === 1 ? '' : 's'} detected`}
        onClose={() => setFocusOpen(false)}
      >
        <EChartWrapper
          option={signalOption}
          testId="anomaly-focus-chart"
          style={{ height: '100%', minHeight: 420 }}
        />
      </ChartFocusModal>
    </div>
  );
};
