import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Download, Layers, Maximize2, Plus, RotateCcw, SlidersHorizontal, Trash2, Waves } from 'lucide-react';
import type {
  AnomalyEvent,
  Dataset,
  ProcessingOp,
  ProjectAnnotation,
  WindowFunctionType,
} from '../../types/workbench';
import {
  applyProcessingOp,
  computeFFT,
  computeSpectrogram,
  computeSummaryStats,
  linearInterpolate,
  rollingStats,
} from '../../lib/dsp';
import { EChartWrapper, getChartTheme } from '../EChartWrapper';
import { Button } from '../ui/button';
import { Input, Label, Select, SettingsSlider } from '../ui/controls';
import { DisclosurePanel } from '../ui/disclosure';
import { ChartFocusModal } from '../ui/loading';
import { SectionHeader, SegmentedTabs } from '../ui/primitives';
import { cn, csvEscape, downloadTextFile, formatNum, formatTimeAxis, formatTimeShort } from '../../lib/utils';

interface SignalWorkbenchViewProps {
  dataset: Dataset;
  theme: 'light' | 'dark';
  activeChannel: string;
  onSelectChannel: (ch: string) => void;
  events: AnomalyEvent[];
  annotations: ProjectAnnotation[];
  onAddAnnotation: (channel: string, index: number, text: string) => void;
  onDeleteAnnotation: (id: string) => void;
  focusedEvent: AnomalyEvent | null;
}

const PROCESSING_OPTIONS: Array<{ value: ProcessingOp; label: string }> = [
  { value: 'raw', label: 'Raw (Interpolated)' },
  { value: 'moving_average', label: 'Moving Average' },
  { value: 'ema', label: 'Exponential Smoothing' },
  { value: 'median_filter', label: 'Median Filter' },
  { value: 'lowpass', label: 'Butterworth Lowpass (IIR)' },
  { value: 'highpass', label: 'Butterworth Highpass (IIR)' },
  { value: 'bandpass', label: 'Butterworth Bandpass (IIR)' },
  { value: 'detrend', label: 'Linear Detrend' },
  { value: 'normalize', label: 'Normalize [0, 1]' },
  { value: 'standardize', label: 'Standardize (Z)' },
  { value: 'rolling_std', label: 'Rolling Std Dev' },
];

export const SignalWorkbenchView: React.FC<SignalWorkbenchViewProps> = ({
  dataset,
  theme,
  activeChannel,
  onSelectChannel,
  events,
  annotations,
  onAddAnnotation,
  onDeleteAnnotation,
  focusedEvent,
}) => {
  const [selectedChannels, setSelectedChannels] = useState<string[]>(() =>
    dataset.channels.slice(0, 2).map((c) => c.key)
  );
  const [op, setOp] = useState<ProcessingOp>('ema');
  const [windowSize, setWindowSize] = useState(15);
  const [alpha, setAlpha] = useState(0.28);
  const [lowCutHz, setLowCutHz] = useState(0.4);
  const [highCutHz, setHighCutHz] = useState(2.8);
  const [showOverlay, setShowOverlay] = useState(true);
  const [showRollingBand, setShowRollingBand] = useState(true);
  const [showAnomalies, setShowAnomalies] = useState(true);
  const [fftWindow, setFftWindow] = useState<WindowFunctionType>('hanning');
  const [stftWinSize, setStftWinSize] = useState<number>(64);
  const [analysisTab, setAnalysisTab] = useState<'spectrum' | 'spectrogram' | 'stats' | 'annotations'>('spectrum');
  const [focusOpen, setFocusOpen] = useState(false);
  const [windowPct, setWindowPct] = useState<'100' | '50' | '25'>('100');
  const [annotationText, setAnnotationText] = useState('');
  const [annotationIdx, setAnnotationIdx] = useState(185);
  const [syncKey, setSyncKey] = useState(0);

  const tokens = useMemo(() => getChartTheme(theme), [theme]);

  // Keep valid channel selection when dataset switches
  const primaryChannelMeta =
    dataset.channels.find((c) => c.key === activeChannel) ?? dataset.channels[0];
  const primaryKey = primaryChannelMeta.key;

  const visibleChannels = useMemo(() => {
    const valid = selectedChannels.filter((k) => dataset.channels.some((c) => c.key === k));
    if (!valid.includes(primaryKey)) return [primaryKey, ...valid].slice(0, 3);
    return valid;
  }, [selectedChannels, dataset.channels, primaryKey]);

  const timeLabels = useMemo(
    () => dataset.timestamps.map((t) => formatTimeAxis(t)),
    [dataset.timestamps]
  );

  const primaryRaw = useMemo(
    () => dataset.data[primaryKey] ?? [],
    [dataset.data, primaryKey]
  );
  const primaryInterp = useMemo(() => linearInterpolate(primaryRaw), [primaryRaw]);
  const nyquistHz = Math.max(0.2, dataset.sampleRateHz * 0.5);
  const safeLowCut = Math.max(0.05, Math.min(nyquistHz * 0.85, lowCutHz));
  const safeHighCut = Math.max(Math.min(nyquistHz * 0.92, safeLowCut + 0.1), Math.min(nyquistHz * 0.95, highCutHz));

  const primaryProcessed = useMemo(
    () =>
      applyProcessingOp(
        primaryRaw,
        op,
        windowSize,
        alpha,
        dataset.sampleRateHz,
        safeLowCut,
        safeHighCut
      ),
    [primaryRaw, op, windowSize, alpha, dataset.sampleRateHz, safeLowCut, safeHighCut]
  );
  const rStats = useMemo(
    () => rollingStats(primaryInterp, Math.max(5, windowSize)),
    [primaryInterp, windowSize]
  );
  const summaryStats = useMemo(
    () => computeSummaryStats(primaryRaw, dataset.sampleRateHz),
    [primaryRaw, dataset.sampleRateHz]
  );
  const fftResult = useMemo(
    () => computeFFT(op === 'raw' ? primaryInterp : primaryProcessed, dataset.sampleRateHz, fftWindow, true),
    [op, primaryInterp, primaryProcessed, dataset.sampleRateHz, fftWindow]
  );
  const spectrogramResult = useMemo(
    () =>
      computeSpectrogram(
        op === 'raw' ? primaryInterp : primaryProcessed,
        dataset.sampleRateHz,
        stftWinSize,
        Math.max(4, Math.floor(stftWinSize / 4)),
        fftWindow
      ),
    [op, primaryInterp, primaryProcessed, dataset.sampleRateHz, stftWinSize, fftWindow]
  );

  const channelEvents = useMemo(
    () => events.filter((e) => e.datasetId === dataset.id && e.channel === primaryKey),
    [events, dataset.id, primaryKey]
  );

  const channelAnnotations = useMemo(
    () => annotations.filter((a) => a.datasetId === dataset.id && a.channel === primaryKey),
    [annotations, dataset.id, primaryKey]
  );

  const zoomRange = useMemo<[number, number]>(() => {
    if (focusedEvent && focusedEvent.channel === primaryKey && dataset.timestamps.length > 0) {
      const n = dataset.timestamps.length;
      const start = Math.max(0, ((focusedEvent.startIndex - 45) / n) * 100);
      const end = Math.min(100, ((focusedEvent.endIndex + 45) / n) * 100);
      return [Math.max(0, start), Math.max(start + 10, end)];
    }
    if (windowPct === '50') return [0, 50];
    if (windowPct === '25') return [50, 75];
    return [0, 100];
  }, [focusedEvent, primaryKey, dataset.timestamps.length, windowPct]);

  const primaryOption = useMemo<EChartsOption>(() => {
    const series: Array<NonNullable<EChartsOption['series']> extends (infer U)[] | infer _ ? U : never> = [
      {
        name: `${primaryChannelMeta.label} (raw)`,
        type: 'line',
        data: primaryInterp,
        showSymbol: false,
        lineStyle: { width: 1.4, color: primaryChannelMeta.color, opacity: showOverlay && op !== 'raw' ? 0.45 : 0.95 },
        itemStyle: { color: primaryChannelMeta.color },
        z: 2,
        markArea:
          showAnomalies && channelEvents.length > 0
            ? {
                silent: true,
                itemStyle: {
                  color: tokens.isDark ? 'rgba(251, 113, 133, 0.14)' : 'rgba(190, 18, 60, 0.09)',
                },
                data: channelEvents.slice(0, 20).map((evt) => [
                  {
                    xAxis: evt.startIndex,
                    name: evt.kind === 'collective' ? 'collective' : undefined,
                    label: {
                      show: evt.endIndex - evt.startIndex >= 8,
                      fontSize: 10,
                      color: tokens.crit,
                      position: 'insideTop',
                    },
                  },
                  { xAxis: Math.min(timeLabels.length - 1, Math.max(evt.endIndex, evt.startIndex + 1)) },
                ] as [{ xAxis: number; name?: string; label: { show: boolean; fontSize: number; color: string; position: 'insideTop' } }, { xAxis: number }]),
              }
            : undefined,
        markPoint:
          showAnomalies || channelAnnotations.length > 0
            ? {
                symbolSize: 8,
                label: { show: false },
                data: [
                  ...(showAnomalies
                    ? channelEvents.slice(0, 30).map((evt) => ({
                        name: `${evt.kind} (${formatNum(evt.peakScore, 2)})`,
                        coord: [evt.startIndex, evt.peakValue] as [number, number],
                        label: { show: false },
                        itemStyle: {
                          color:
                            evt.kind === 'collective'
                              ? tokens.crit
                              : evt.kind === 'contextual'
                              ? tokens.warn
                              : tokens.accent,
                        },
                        value: `${evt.kind} (${formatNum(evt.peakScore, 2)})`,
                      }))
                    : []),
                  ...channelAnnotations.map((a) => ({
                    name: a.text,
                    coord: [a.index, primaryInterp[a.index] ?? 0] as [number, number],
                    symbol: 'pin',
                    symbolSize: 22,
                    itemStyle: { color: tokens.good },
                    label: { show: false },
                    value: a.text,
                  })),
                ],
              }
            : undefined,
      },
    ];

    if (showOverlay && op !== 'raw') {
      series.push({
        name: PROCESSING_OPTIONS.find((o) => o.value === op)?.label ?? op,
        type: 'line',
        data: primaryProcessed,
        showSymbol: false,
        lineStyle: { width: 1.9, color: tokens.isDark ? '#f8fafc' : '#111827' },
        itemStyle: { color: tokens.isDark ? '#f8fafc' : '#111827' },
        z: 4,
      });
    }

    if (showRollingBand && (op === 'raw' || op === 'moving_average' || op === 'ema' || op === 'median_filter')) {
      series.push(
        {
          name: 'Rolling +2σ',
          type: 'line',
          data: rStats.upper,
          showSymbol: false,
          lineStyle: { width: 0.9, type: 'dashed', color: tokens.muted, opacity: 0.55 },
          symbol: 'none',
          silent: true,
        },
        {
          name: 'Rolling -2σ',
          type: 'line',
          data: rStats.lower,
          showSymbol: false,
          lineStyle: { width: 0.9, type: 'dashed', color: tokens.muted, opacity: 0.55 },
          symbol: 'none',
          silent: true,
        }
      );
    }

    return {
      animation: false,
      grid: { left: 54, right: 20, top: 52, bottom: 54 },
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
        itemWidth: 14,
        itemHeight: 2,
      },
      toolbox: {
        right: 12,
        top: -2,
        iconStyle: { borderColor: tokens.muted },
        feature: {
          dataZoom: { yAxisIndex: 'none', title: { zoom: 'Box zoom', back: 'Reset zoom' } },
          restore: { title: 'Reset view' },
        },
      },
      xAxis: {
        type: 'category',
        data: timeLabels,
        axisLine: { lineStyle: { color: tokens.axis } },
        axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
      },
      yAxis: {
        type: 'value',
        name: op === 'normalize' ? 'norm' : op === 'standardize' ? 'σ' : primaryChannelMeta.unit,
        nameTextStyle: { color: tokens.muted, fontSize: 10 },
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
      },
      dataZoom: [
        { type: 'inside', start: zoomRange[0], end: zoomRange[1] },
        {
          type: 'slider',
          height: 18,
          bottom: 10,
          start: zoomRange[0],
          end: zoomRange[1],
          borderColor: tokens.border,
          fillerColor: tokens.isDark ? 'rgba(59,130,246,0.18)' : 'rgba(29,78,216,0.10)',
          textStyle: { color: tokens.muted, fontSize: 10 },
        },
      ],
      series,
    };
  }, [
    primaryChannelMeta,
    primaryInterp,
    primaryProcessed,
    op,
    showOverlay,
    showRollingBand,
    showAnomalies,
    channelEvents,
    channelAnnotations,
    rStats,
    timeLabels,
    tokens,
    zoomRange,
  ]);

  const secondaryOption = useMemo<EChartsOption>(() => {
    const others = visibleChannels.filter((k) => k !== primaryKey);
    const activeKeys = others.length > 0 ? others : dataset.channels.slice(1, 3).map((c) => c.key);
    return {
      animation: false,
      grid: { left: 54, right: 20, top: 28, bottom: 26 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: tokens.panel,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
      },
      legend: {
        top: 2,
        left: 50,
        textStyle: { color: tokens.muted, fontSize: 11 },
        itemWidth: 14,
        itemHeight: 2,
      },
      xAxis: {
        type: 'category',
        data: timeLabels,
        axisLine: { lineStyle: { color: tokens.axis } },
        axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
      },
      dataZoom: [{ type: 'inside', start: zoomRange[0], end: zoomRange[1] }],
      series: activeKeys.map((k) => {
        const meta = dataset.channels.find((c) => c.key === k)!;
        return {
          name: `${meta.label} (${meta.unit})`,
          type: 'line',
          showSymbol: false,
          lineStyle: { width: 1.4, color: meta.color },
          itemStyle: { color: meta.color },
          data: linearInterpolate(dataset.data[k] ?? []),
        };
      }),
    };
  }, [visibleChannels, primaryKey, dataset, timeLabels, tokens, zoomRange]);

  const fftOption = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 54, right: 20, top: 24, bottom: 32 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tokens.panel,
      borderColor: tokens.border,
      textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
      valueFormatter: (v) => (typeof v === 'number' ? v.toFixed(4) : String(v)),
    },
    xAxis: {
      type: 'category',
      name: 'Hz',
      nameLocation: 'end',
      nameTextStyle: { color: tokens.muted, fontSize: 10 },
      data: fftResult.frequencies.map((f) => f.toFixed(2)),
      axisLine: { lineStyle: { color: tokens.axis } },
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    yAxis: {
      type: 'value',
      name: 'Mag',
      nameTextStyle: { color: tokens.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: tokens.grid } },
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    series: [
      {
        name: 'Magnitude',
        type: 'line',
        data: fftResult.magnitudes,
        showSymbol: false,
        lineStyle: { width: 1.5, color: tokens.accent },
        areaStyle: { color: tokens.isDark ? 'rgba(59,130,246,0.16)' : 'rgba(29,78,216,0.09)' },
      },
    ],
  }), [fftResult, tokens]);

  const spectrogramOption = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 54, right: 64, top: 18, bottom: 32 },
    tooltip: {
      position: 'top',
      backgroundColor: tokens.panel,
      borderColor: tokens.border,
      textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
      formatter: (params: unknown) => {
        const p = params as { value: [number, number, number] };
        const t = spectrogramResult.times[p.value[0]] ?? '';
        const f = spectrogramResult.frequencies[p.value[1]] ?? '';
        return `${t} · ${f} Hz<br/>Mag: ${p.value[2].toFixed(4)}`;
      },
    },
    xAxis: {
      type: 'category',
      name: 'Time',
      nameTextStyle: { color: tokens.muted, fontSize: 10 },
      data: spectrogramResult.times,
      axisLine: { lineStyle: { color: tokens.axis } },
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    yAxis: {
      type: 'category',
      name: 'Hz',
      nameTextStyle: { color: tokens.muted, fontSize: 10 },
      data: spectrogramResult.frequencies,
      axisLine: { lineStyle: { color: tokens.axis } },
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    visualMap: {
      min: spectrogramResult.minMag,
      max: Math.max(spectrogramResult.minMag + 1e-4, spectrogramResult.maxMag),
      calculable: false,
      orient: 'vertical',
      right: 6,
      top: 'center',
      itemWidth: 10,
      itemHeight: 130,
      textStyle: { color: tokens.muted, fontSize: 9, fontFamily: 'IBM Plex Mono, monospace' },
      inRange: {
        color: tokens.isDark
          ? ['#0f172a', '#1d4ed8', '#06b6d4', '#facc15', '#fb7185']
          : ['#f1f5f9', '#60a5fa', '#2563eb', '#f59e0b', '#be123c'],
      },
    },
    series: [
      {
        name: 'STFT Magnitude',
        type: 'heatmap',
        data: spectrogramResult.matrix,
        emphasis: { itemStyle: { borderColor: tokens.text, borderWidth: 1 } },
      },
    ],
  }), [spectrogramResult, tokens]);

  const handleExportProcessed = () => {
    const header = ['timestamp', `${primaryKey}_raw`, `${primaryKey}_${op}`].join(',');
    const rows = dataset.timestamps.map((ts, i) =>
      [new Date(ts).toISOString(), csvEscape(primaryRaw[i] ?? ''), csvEscape(primaryProcessed[i]?.toFixed(5))].join(',')
    );
    downloadTextFile(`${dataset.id}_${primaryKey}_${op}.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-4 anim-stagger">
      <SectionHeader
        title="Signal Workbench"
        description={`${dataset.name} · ${dataset.sampleRateHz} Hz · ${dataset.timestamps.length} samples · Synchronized zoom & brush`}
        actions={
          <>
            <SegmentedTabs
              value={windowPct}
              onChange={setWindowPct}
              items={[
                { value: '100', label: 'Full' },
                { value: '50', label: 'First 50%' },
                { value: '25', label: 'Mid 25%' },
              ]}
            />
            <Button variant="outline" size="sm" onClick={() => setSyncKey((k) => k + 1)}>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Zoom</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportProcessed}>
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
          </>
        }
      />

      {/* Signal Controls — Collapsible Apple-style Disclosure */}
      <DisclosurePanel
        title="Signal Controls"
        subtitle={`${primaryChannelMeta.label} · ${PROCESSING_OPTIONS.find((o) => o.value === op)?.label ?? op}${showAnomalies ? ` · ${channelEvents.length} anomalies` : ''}`}
        icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
        defaultOpen={false}
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <Label htmlFor="wb-primary-ch">Primary Channel</Label>
            <Select
              id="wb-primary-ch"
              value={primaryKey}
              onChange={(e) => onSelectChannel(e.target.value)}
              className="mt-1"
            >
              {dataset.channels.map((ch) => (
                <option key={ch.key} value={ch.key}>
                  {ch.label} ({ch.unit})
                </option>
              ))}
            </Select>
          </div>

          <div className="w-44">
            <Label htmlFor="wb-proc-op">Processing Operation</Label>
            <Select
              id="wb-proc-op"
              value={op}
              onChange={(e) => setOp(e.target.value as ProcessingOp)}
              className="mt-1"
            >
              {PROCESSING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </div>

          {(op === 'moving_average' || op === 'median_filter' || op === 'rolling_std') && (
            <div className="w-24">
              <Label htmlFor="wb-win">Window ({windowSize})</Label>
              <Input
                id="wb-win"
                type="number"
                min={3}
                max={151}
                step={2}
                value={windowSize}
                onChange={(e) => setWindowSize(Math.max(3, Number(e.target.value) || 3))}
                className="mt-1 font-mono tabular-nums"
              />
            </div>
          )}

          {op === 'ema' && (
            <div className="w-40">
              <Label htmlFor="wb-alpha">EMA Alpha</Label>
              <SettingsSlider
                id="wb-alpha"
                min={0.05}
                max={0.95}
                step={0.05}
                value={alpha}
                onChange={setAlpha}
                formatValue={(v) => v.toFixed(2)}
                className="mt-2"
              />
            </div>
          )}

          {(op === 'highpass' || op === 'bandpass') && (
            <div className="w-28">
              <Label htmlFor="wb-locut">Low Cut (Hz)</Label>
              <Input
                id="wb-locut"
                type="number"
                step={0.1}
                min={0.05}
                max={Number((nyquistHz * 0.85).toFixed(2))}
                value={lowCutHz}
                onChange={(e) => setLowCutHz(Number(e.target.value) || 0.4)}
                className="mt-1 font-mono tabular-nums"
              />
            </div>
          )}

          {(op === 'lowpass' || op === 'bandpass') && (
            <div className="w-28">
              <Label htmlFor="wb-hicut">High Cut (Hz)</Label>
              <Input
                id="wb-hicut"
                type="number"
                step={0.1}
                min={0.1}
                max={Number((nyquistHz * 0.95).toFixed(2))}
                value={highCutHz}
                onChange={(e) => setHighCutHz(Number(e.target.value) || 2.5)}
                className="mt-1 font-mono tabular-nums"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pb-1 text-xs text-ink-muted">
            <label className="flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={showOverlay}
                onChange={(e) => setShowOverlay(e.target.checked)}
                className="accent-[var(--accent-main)]"
              />
              <span>Processed overlay</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={showRollingBand}
                onChange={(e) => setShowRollingBand(e.target.checked)}
                className="accent-[var(--accent-main)]"
              />
              <span>±2σ envelope</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={showAnomalies}
                onChange={(e) => setShowAnomalies(e.target.checked)}
                className="accent-[var(--accent-main)]"
              />
              <span>Anomalies ({channelEvents.length})</span>
            </label>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-1.5 pb-0.5">
            {dataset.channels.map((ch) => {
              const on = visibleChannels.includes(ch.key);
              return (
                <button
                  key={ch.key}
                  type="button"
                  onClick={() => {
                    if (ch.key === primaryKey) return;
                    setSelectedChannels((prev) =>
                      prev.includes(ch.key) ? prev.filter((k) => k !== ch.key) : [...prev, ch.key]
                    );
                  }}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap tap-press',
                    on
                      ? 'bg-accent-soft text-accent'
                      : 'bg-surface/70 text-ink-muted hover:bg-surface hover:text-ink'
                  )}
                >
                  {ch.label}
                </button>
              );
            })}
          </div>
        </div>
      </DisclosurePanel>

      {/* Primary Signal Plot — Hero Focal Canvas */}
      <div className="rounded-xl border border-line/75 bg-panel p-4">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-ink">
            {primaryChannelMeta.label}
            <span className="ml-2 font-normal text-ink-subtle">
              {primaryChannelMeta.description ?? 'Time-domain waveform'}
            </span>
          </span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-ink-subtle tabular-nums">
              Mean {formatNum(summaryStats.mean)} · RMS {formatNum(summaryStats.rms)} · Δ {formatNum(summaryStats.peakToPeak)} {primaryChannelMeta.unit}
            </span>
            <button
              type="button"
              onClick={() => setFocusOpen(true)}
              title="Expand chart in focus mode"
              aria-label="Expand waveform chart in focus mode"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-subtle hover:bg-surface hover:text-ink cursor-pointer tap-press"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <EChartWrapper
          key={`main-${syncKey}-${dataset.id}-${primaryKey}`}
          option={primaryOption}
          group="wb_sync"
          testId="workbench-primary-chart"
          style={{ height: 320 }}
          onPointClick={(params: unknown) => {
            const p = params as { dataIndex?: number };
            if (typeof p?.dataIndex === 'number') {
              setAnnotationIdx(p.dataIndex);
              setAnalysisTab('annotations');
            }
          }}
        />
      </div>

      {/* Synchronized Companion Channels — Collapsible */}
      {dataset.channels.length > 1 && (
        <DisclosurePanel
          title="Companion Channels"
          subtitle={`${(() => {
            const c = visibleChannels.filter((k) => k !== primaryKey).length || Math.min(2, dataset.channels.length - 1);
            return `${c} linked ${c === 1 ? 'plot' : 'plots'}`;
          })()}`}
          icon={<Layers className="h-3.5 w-3.5" />}
          defaultOpen
        >
          <EChartWrapper
            key={`sec-${syncKey}-${dataset.id}`}
            option={secondaryOption}
            group="wb_sync"
            testId="workbench-secondary-chart"
            style={{ height: 175 }}
          />
        </DisclosurePanel>
      )}

      {/* Lower Analysis Panel — Collapsible */}
      <DisclosurePanel
        title="Spectrum, Statistics & Annotations"
        subtitle={`Peak ${fftResult.dominantFreqHz.toFixed(2)} Hz · ${channelAnnotations.length} ${channelAnnotations.length === 1 ? 'note' : 'notes'}`}
        icon={<Waves className="h-3.5 w-3.5" />}
        defaultOpen={false}
        bodyClassName="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            value={analysisTab}
            onChange={setAnalysisTab}
            items={[
              { value: 'spectrum', label: 'FFT Spectrum' },
              { value: 'spectrogram', label: 'Spectrogram' },
              { value: 'stats', label: 'Signal Statistics' },
              { value: 'annotations', label: `Annotations (${channelAnnotations.length})` },
            ]}
          />
          {analysisTab === 'spectrum' && (
            <div className="flex items-center gap-2 text-[11px]">
              <span className="text-ink-muted">Window:</span>
              <Select
                aria-label="FFT window function"
                value={fftWindow}
                onChange={(e) => setFftWindow(e.target.value as WindowFunctionType)}
                className="h-7 w-28"
              >
                <option value="hanning">Hanning</option>
                <option value="hamming">Hamming</option>
                <option value="blackman">Blackman</option>
                <option value="none">Rectangular</option>
              </Select>
              <span className="font-mono text-ink-subtle tabular-nums whitespace-nowrap">
                Dominant: {fftResult.dominantFreqHz.toFixed(2)} Hz · N={fftResult.fftSize}
              </span>
            </div>
          )}
          {analysisTab === 'spectrogram' && (
            <div className="flex items-center gap-2 text-[11px]">
              <span className="text-ink-muted">STFT Window:</span>
              <Select
                aria-label="STFT window size"
                value={String(stftWinSize)}
                onChange={(e) => setStftWinSize(Number(e.target.value))}
                className="h-7 w-24"
              >
                <option value="32">32 pts</option>
                <option value="64">64 pts</option>
                <option value="128">128 pts</option>
              </Select>
              <span className="font-mono text-ink-subtle tabular-nums whitespace-nowrap">
                {spectrogramResult.times.length} frames · hop {spectrogramResult.hopSize}
              </span>
            </div>
          )}
        </div>

        {analysisTab === 'spectrum' && (
          <EChartWrapper
            option={fftOption}
            testId="workbench-fft-chart"
            style={{ height: 195 }}
          />
        )}

        {analysisTab === 'spectrogram' && (
          <EChartWrapper
            option={spectrogramOption}
            testId="workbench-spectrogram-chart"
            style={{ height: 225 }}
          />
        )}

        {analysisTab === 'stats' && (
          <dl className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-x-5 gap-y-3 pt-1">
            {[
              ['Mean', `${formatNum(summaryStats.mean)} ${primaryChannelMeta.unit}`],
              ['Std Dev', `${formatNum(summaryStats.std)} ${primaryChannelMeta.unit}`],
              ['Median', `${formatNum(summaryStats.median)} ${primaryChannelMeta.unit}`],
              ['RMS', `${formatNum(summaryStats.rms)} ${primaryChannelMeta.unit}`],
              ['Min / Max', `${formatNum(summaryStats.min, 2)} / ${formatNum(summaryStats.max, 2)}`],
              ['P5 / P95', `${formatNum(summaryStats.p5, 2)} / ${formatNum(summaryStats.p95, 2)}`],
              ['Crest Factor', formatNum(summaryStats.crestFactor, 3)],
              ['Skewness', formatNum(summaryStats.skewness, 3)],
              ['Kurtosis', formatNum(summaryStats.kurtosis, 3)],
              ['Zero Cross Rate', formatNum(summaryStats.zeroCrossingRate, 4)],
              ['Dominant Freq', summaryStats.dominantFrequencyHz !== null ? `${summaryStats.dominantFrequencyHz.toFixed(2)} Hz` : '—'],
              ['Spectral Entropy', summaryStats.spectralEntropy !== null ? formatNum(summaryStats.spectralEntropy, 3) : '—'],
            ].map(([label, val]) => (
              <div key={label} className="border-t border-line/60 pt-2">
                <dt className="text-[10px] text-ink-subtle">{label}</dt>
                <dd className="mt-0.5 font-mono text-xs font-medium text-ink tabular-nums truncate">
                  {val}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {analysisTab === 'annotations' && (
          <div className="space-y-3">
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!annotationText.trim()) return;
                onAddAnnotation(
                  primaryKey,
                  Math.max(0, Math.min(dataset.timestamps.length - 1, annotationIdx)),
                  annotationText.trim()
                );
                setAnnotationText('');
              }}
            >
              <div className="w-28">
                <Label htmlFor="ann-idx">Sample Index</Label>
                <Input
                  id="ann-idx"
                  type="number"
                  min={0}
                  max={Math.max(0, dataset.timestamps.length - 1)}
                  value={annotationIdx}
                  onChange={(e) => setAnnotationIdx(Number(e.target.value) || 0)}
                  className="mt-1 font-mono tabular-nums"
                />
              </div>
              <div className="flex-1 min-w-[200px]">
                <Label htmlFor="ann-note">Annotation Note</Label>
                <Input
                  id="ann-note"
                  placeholder="e.g., Bearing inner-race impulse after load ramp"
                  value={annotationText}
                  onChange={(e) => setAnnotationText(e.target.value)}
                  className="mt-1"
                />
              </div>
              <Button type="submit" size="default" disabled={!annotationText.trim()}>
                <Plus className="h-3.5 w-3.5" />
                <span>Add Annotation</span>
              </Button>
            </form>

            {channelAnnotations.length === 0 ? (
              <p className="text-xs text-ink-subtle">
                No annotations on {primaryChannelMeta.label}. Click a point on the waveform above or add one manually.
              </p>
            ) : (
              <div className="divide-y divide-line/65 border-t border-line/65">
                {channelAnnotations.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono text-ink-subtle tabular-nums mr-2">
                        #{a.index} · {formatTimeShort(a.timestamp)}
                      </span>
                      <span className="text-ink">{a.text}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteAnnotation(a.id)}
                      aria-label={`Delete annotation ${a.text}`}
                      title="Delete annotation"
                      className="rounded-md p-1 text-ink-muted hover:bg-surface hover:text-crit cursor-pointer tap-press"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </DisclosurePanel>

      <ChartFocusModal
        open={focusOpen}
        title={`${primaryChannelMeta.label} — Focus View`}
        subtitle={`${dataset.name} · ${PROCESSING_OPTIONS.find((o) => o.value === op)?.label ?? op} · ${dataset.sampleRateHz} Hz`}
        onClose={() => setFocusOpen(false)}
      >
        <EChartWrapper
          option={primaryOption}
          testId="workbench-focus-chart"
          style={{ height: '100%' }}
        />
      </ChartFocusModal>
    </div>
  );
};
