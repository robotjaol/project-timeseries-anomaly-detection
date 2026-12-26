import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Download, Play, SlidersHorizontal, Trash2 } from 'lucide-react';
import type {
  Dataset,
  DetectorMethod,
  DetectorParams,
  ExperimentRecord,
} from '../../types/workbench';
import {
  computeThresholdSweep,
  DETECTOR_META,
  evaluateAgainstGroundTruth,
  runAnomalyDetector,
} from '../../lib/anomaly';
import { EChartWrapper, getChartTheme } from '../EChartWrapper';
import { Button } from '../ui/button';
import { Input, Label, Select } from '../ui/controls';
import { DisclosurePanel } from '../ui/disclosure';
import { SectionHeader, SegmentedTabs } from '../ui/primitives';
import { cn, csvEscape, downloadTextFile, formatNum, formatPct, makeId } from '../../lib/utils';

interface ExperimentStudioViewProps {
  dataset: Dataset;
  theme: 'light' | 'dark';
  baseParams: DetectorParams;
  experiments: ExperimentRecord[];
  onSaveExperiment: (exp: ExperimentRecord) => void;
  onDeleteExperiment: (id: string) => void;
}

const BENCHMARK_METHODS: DetectorMethod[] = [
  'rolling_zscore',
  'zscore',
  'iqr',
  'moving_deviation',
  'mahalanobis',
  'isolation_forest',
  'reconstruction_error',
];

export const ExperimentStudioView: React.FC<ExperimentStudioViewProps> = ({
  dataset,
  theme,
  baseParams,
  experiments,
  onSaveExperiment,
  onDeleteExperiment,
}) => {
  const [channel, setChannel] = useState(
    dataset.groundTruth[0]?.channel && dataset.channels.some((c) => c.key === dataset.groundTruth[0].channel)
      ? dataset.groundTruth[0].channel
      : dataset.channels[0]?.key ?? ''
  );
  const [expName, setExpName] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<DetectorMethod>(baseParams.method);
  const [sensitivity, setSensitivity] = useState(baseParams.sensitivity);
  const [windowSize, setWindowSize] = useState(baseParams.windowSize);
  const [activeExpId, setActiveExpId] = useState<string | null>(experiments[0]?.id ?? null);
  const [metricMode, setMetricMode] = useState<'sample' | 'event'>('sample');

  const tokens = useMemo(() => getChartTheme(theme), [theme]);
  const chMeta = dataset.channels.find((c) => c.key === channel) ?? dataset.channels[0];
  const hasGroundTruth = dataset.groundTruth.some((g) => g.channel === chMeta.key || g.channel === '*');

  const datasetExperiments = useMemo(
    () => experiments.filter((e) => e.datasetId === dataset.id),
    [experiments, dataset.id]
  );

  // Instant browser-side comparison across all algorithms for the active dataset/channel
  const liveBenchmark = useMemo(() => {
    const raw = dataset.data[chMeta.key] ?? [];
    return BENCHMARK_METHODS.map((method) => {
      const p: DetectorParams = {
        ...baseParams,
        method,
        channel: chMeta.key,
        sensitivity,
        windowSize,
      };
      const det = runAnomalyDetector(
        dataset.id,
        dataset.timestamps,
        raw,
        p,
        chMeta.unit,
        dataset.data
      );
      const metrics = evaluateAgainstGroundTruth(
        det.flags,
        dataset.groundTruth,
        chMeta.key,
        dataset.sampleRateHz
      );
      const sweep = computeThresholdSweep(
        det.scores,
        dataset.groundTruth,
        chMeta.key,
        dataset.sampleRateHz,
        14
      );
      return { method, label: DETECTOR_META[method].shortLabel, metrics, sweep, executionMs: det.executionMs, params: p };
    });
  }, [dataset, chMeta, baseParams, sensitivity, windowSize]);

  const activeExperiment =
    datasetExperiments.find((e) => e.id === activeExpId) ?? null;

  const activeBenchmark =
    activeExperiment
      ? {
          label: activeExperiment.name,
          metrics: activeExperiment.metrics,
          sweep: activeExperiment.thresholdSweep,
        }
      : liveBenchmark.find((b) => b.method === selectedMethod) ?? liveBenchmark[0];

  const handleRunAndSave = () => {
    const row = liveBenchmark.find((b) => b.method === selectedMethod) ?? liveBenchmark[0];
    const record: ExperimentRecord = {
      id: makeId('exp'),
      name: expName.trim() || `${DETECTOR_META[selectedMethod].shortLabel} (s=${sensitivity.toFixed(1)}, w=${windowSize})`,
      datasetId: dataset.id,
      channel: chMeta.key,
      method: selectedMethod,
      params: row.params,
      metrics: row.metrics,
      thresholdSweep: row.sweep,
      executedAt: new Date().toISOString(),
      executionMs: row.executionMs,
      metricOrigin: 'computed_browser',
    };
    onSaveExperiment(record);
    setActiveExpId(record.id);
    setExpName('');
  };

  const handleRunFullSweep = () => {
    liveBenchmark.forEach((row) => {
      onSaveExperiment({
        id: makeId('exp'),
        name: `${DETECTOR_META[row.method].shortLabel} · ${chMeta.key}`,
        datasetId: dataset.id,
        channel: chMeta.key,
        method: row.method,
        params: row.params,
        metrics: row.metrics,
        thresholdSweep: row.sweep,
        executedAt: new Date().toISOString(),
        executionMs: row.executionMs,
        metricOrigin: 'computed_browser',
      });
    });
  };

  const comparisonOption = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 48, right: 16, top: 32, bottom: 32 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: tokens.panel,
      borderColor: tokens.border,
      textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
    },
    legend: { top: 4, textStyle: { color: tokens.muted, fontSize: 11 } },
    xAxis: {
      type: 'category',
      data: liveBenchmark.map((b) => b.label),
      axisLabel: { color: tokens.muted, fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      max: 1,
      splitLine: { lineStyle: { color: tokens.grid } },
      axisLabel: {
        color: tokens.muted,
        fontSize: 10,
        formatter: (v: number) => `${Math.round(v * 100)}%`,
      },
    },
    series: [
      {
        name: metricMode === 'sample' ? 'Precision' : 'Event Precision',
        type: 'bar',
        data: liveBenchmark.map((b) =>
          Number((metricMode === 'sample' ? b.metrics.precision : b.metrics.eventPrecision).toFixed(3))
        ),
        itemStyle: { color: tokens.accent },
      },
      {
        name: metricMode === 'sample' ? 'Recall' : 'Event Recall',
        type: 'bar',
        data: liveBenchmark.map((b) =>
          Number((metricMode === 'sample' ? b.metrics.recall : b.metrics.eventRecall).toFixed(3))
        ),
        itemStyle: { color: tokens.good },
      },
      {
        name: metricMode === 'sample' ? 'F1 Score' : 'Event F1',
        type: 'bar',
        data: liveBenchmark.map((b) =>
          Number((metricMode === 'sample' ? b.metrics.f1 : b.metrics.eventF1).toFixed(3))
        ),
        itemStyle: { color: tokens.warn },
      },
    ],
  }), [liveBenchmark, metricMode, tokens]);

  const sweepOption = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 48, right: 18, top: 32, bottom: 34 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tokens.panel,
      borderColor: tokens.border,
      textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
    },
    legend: { top: 4, textStyle: { color: tokens.muted, fontSize: 11 } },
    xAxis: {
      type: 'category',
      name: 'Threshold',
      nameLocation: 'middle',
      nameGap: 20,
      nameTextStyle: { color: tokens.muted, fontSize: 10 },
      data: activeBenchmark.sweep.map((s) => s.threshold.toFixed(2)),
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    yAxis: {
      type: 'value',
      max: 1,
      splitLine: { lineStyle: { color: tokens.grid } },
      axisLabel: { color: tokens.muted, fontSize: 10 },
    },
    series: [
      {
        name: 'Precision',
        type: 'line',
        showSymbol: false,
        data: activeBenchmark.sweep.map((s) => s.precision),
        lineStyle: { color: tokens.accent, width: 1.7 },
      },
      {
        name: 'Recall',
        type: 'line',
        showSymbol: false,
        data: activeBenchmark.sweep.map((s) => s.recall),
        lineStyle: { color: tokens.good, width: 1.7 },
      },
      {
        name: 'F1',
        type: 'line',
        showSymbol: false,
        data: activeBenchmark.sweep.map((s) => s.f1),
        lineStyle: { color: tokens.warn, width: 2 },
      },
    ],
  }), [activeBenchmark, tokens]);

  const handleExportCsv = () => {
    const header = [
      'method',
      'precision',
      'recall',
      'f1',
      'event_precision',
      'event_recall',
      'event_f1',
      'false_alarm_events',
      'fpr',
      'tp',
      'fp',
      'tn',
      'fn',
      'latency_sec',
      'exec_ms',
      'origin',
    ].join(',');
    const rows = liveBenchmark.map((b) =>
      [
        b.method,
        b.metrics.precision.toFixed(4),
        b.metrics.recall.toFixed(4),
        b.metrics.f1.toFixed(4),
        b.metrics.eventPrecision.toFixed(4),
        b.metrics.eventRecall.toFixed(4),
        b.metrics.eventF1.toFixed(4),
        b.metrics.falseAlarmEvents,
        b.metrics.fpr.toFixed(4),
        b.metrics.tp,
        b.metrics.fp,
        b.metrics.tn,
        b.metrics.fn,
        b.metrics.meanLatencySec !== null ? b.metrics.meanLatencySec.toFixed(3) : '',
        b.executionMs.toFixed(2),
        csvEscape('computed_browser'),
      ].join(',')
    );
    downloadTextFile(`${dataset.id}_experiment_benchmark.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
  };

  const cm = activeBenchmark.metrics;

  return (
    <div className="space-y-4 anim-stagger">
      <SectionHeader
        title="Experiment Studio"
        description="Evaluate detection algorithms against embedded synthetic ground truth with both sample-level and event-level F1 metrics."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={handleRunFullSweep}>
              <Play className="h-3.5 w-3.5" />
              <span>Save All {BENCHMARK_METHODS.length} Runs</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
          </>
        }
      />

      {!hasGroundTruth && (
        <div className="rounded-xl border border-warn/35 bg-warn/6 px-3.5 py-2.5 text-xs text-warn">
          No ground-truth labels exist on channel <strong>{chMeta.label}</strong>. Select a labeled channel (e.g., Vibration RMS on the Industrial Motor dataset) to compute valid Precision/Recall/F1 scores.
        </div>
      )}

      {/* Experiment Runner Bar — Collapsible */}
      <DisclosurePanel
        title="Configure & Save Run"
        subtitle={`${DETECTOR_META[selectedMethod].shortLabel} · s=${sensitivity.toFixed(1)} · w=${windowSize}`}
        icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div>
          <Label htmlFor="exp-ch">Labeled Channel</Label>
          <Select id="exp-ch" value={chMeta.key} onChange={(e) => setChannel(e.target.value)} className="mt-1">
            {dataset.channels.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="exp-method">Method</Label>
          <Select
            id="exp-method"
            value={selectedMethod}
            onChange={(e) => {
              setSelectedMethod(e.target.value as DetectorMethod);
              setActiveExpId(null);
            }}
            className="mt-1"
          >
            {BENCHMARK_METHODS.map((m) => (
              <option key={m} value={m}>
                {DETECTOR_META[m].label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="exp-sens">Sensitivity ({sensitivity.toFixed(1)})</Label>
          <Input
            id="exp-sens"
            type="number"
            step={0.1}
            min={0.8}
            max={5}
            value={sensitivity}
            onChange={(e) => setSensitivity(Number(e.target.value) || 2.5)}
            className="mt-1 font-mono tabular-nums"
          />
        </div>
        <div>
          <Label htmlFor="exp-win">Window Size</Label>
          <Input
            id="exp-win"
            type="number"
            min={5}
            max={200}
            value={windowSize}
            onChange={(e) => setWindowSize(Math.max(5, Number(e.target.value) || 32))}
            className="mt-1 font-mono tabular-nums"
          />
        </div>
        <div>
          <Label htmlFor="exp-name">Run Label (optional)</Label>
          <Input
            id="exp-name"
            placeholder="e.g., Tuned bearing v2"
            value={expName}
            onChange={(e) => setExpName(e.target.value)}
            className="mt-1"
          />
        </div>
        <Button variant="default" size="default" onClick={handleRunAndSave}>
          <Play className="h-3.5 w-3.5" />
          <span>Save Experiment</span>
        </Button>
        </div>
      </DisclosurePanel>

      {/* Charts: Comparison + Threshold Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 rounded-xl border border-line/75 bg-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <div className="text-xs font-semibold text-ink">
              Algorithm Comparison ({chMeta.label})
            </div>
            <SegmentedTabs
              value={metricMode}
              onChange={setMetricMode}
              items={[
                { value: 'sample', label: 'Sample-Level' },
                { value: 'event', label: 'Event-Level' },
              ]}
            />
          </div>
          <EChartWrapper option={comparisonOption} testId="exp-comparison-chart" style={{ height: 230 }} />
        </div>
        <div className="lg:col-span-6 rounded-xl border border-line/75 bg-panel p-4">
          <div className="text-xs font-semibold text-ink mb-1.5">
            Threshold Sensitivity Sweep — {activeBenchmark.label}
          </div>
          <EChartWrapper option={sweepOption} testId="exp-sweep-chart" style={{ height: 230 }} />
        </div>
      </div>

      {/* Confusion Matrix + Live Benchmark Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-xl border border-line/75 bg-panel p-4 space-y-3">
          <div>
            <div className="text-xs font-semibold text-ink">Confusion Matrix</div>
            <div className="text-[11px] text-ink-subtle">
              {activeBenchmark.label} · sample-level vs synthetic truth
            </div>
          </div>

          <div className="grid grid-cols-2 rounded-lg border border-line/65 overflow-hidden divide-x divide-y divide-line/60 font-mono text-xs tabular-nums">
            <div className="bg-good/5 p-3">
              <div className="text-[10px] font-sans text-ink-subtle">True Positive (TP)</div>
              <div className="mt-1 text-lg font-semibold text-good">{cm.tp}</div>
            </div>
            <div className="bg-warn/5 p-3">
              <div className="text-[10px] font-sans text-ink-subtle">False Positive (FP)</div>
              <div className="mt-1 text-lg font-semibold text-warn">{cm.fp}</div>
            </div>
            <div className="bg-crit/5 p-3">
              <div className="text-[10px] font-sans text-ink-subtle">False Negative (FN)</div>
              <div className="mt-1 text-lg font-semibold text-crit">{cm.fn}</div>
            </div>
            <div className="bg-surface/40 p-3">
              <div className="text-[10px] font-sans text-ink-subtle">True Negative (TN)</div>
              <div className="mt-1 text-lg font-semibold text-ink">{cm.tn}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-line/65 pt-2.5 text-[11px]">
            <div>
              <span className="text-ink-subtle">Events matched:</span>{' '}
              <span className="font-mono text-ink tabular-nums">
                {cm.matchedEventCount}/{cm.groundTruthEventCount}
              </span>
            </div>
            <div>
              <span className="text-ink-subtle">Mean latency:</span>{' '}
              <span className="font-mono text-ink tabular-nums">
                {cm.meanLatencySec !== null ? `${cm.meanLatencySec.toFixed(2)}s` : '—'}
              </span>
            </div>
            <div>
              <span className="text-ink-subtle">Event F1:</span>{' '}
              <span className="font-mono font-semibold text-accent tabular-nums">
                {formatPct(cm.eventF1)}
              </span>
            </div>
            <div>
              <span className="text-ink-subtle">False alarms:</span>{' '}
              <span className="font-mono text-ink tabular-nums">{cm.falseAlarmEvents}</span>
            </div>
            <div>
              <span className="text-ink-subtle">FPR:</span>{' '}
              <span className="font-mono text-ink tabular-nums">{formatPct(cm.fpr)}</span>
            </div>
            <div>
              <span className="text-ink-subtle">Accuracy:</span>{' '}
              <span className="font-mono text-ink tabular-nums">{formatPct(cm.accuracy)}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 rounded-xl border border-line/75 bg-panel overflow-hidden">
          <div className="border-b border-line/65 px-4 py-2.5 text-xs font-semibold text-ink">
            Live Evaluation Metrics (computed in browser)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="bg-surface text-ink-subtle border-b border-line">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Algorithm</th>
                  <th className="px-2.5 py-1.5 font-medium text-right">Sample F1</th>
                  <th className="px-2.5 py-1.5 font-medium text-right">Event F1</th>
                  <th className="px-2.5 py-1.5 font-medium text-right">Precision</th>
                  <th className="px-2.5 py-1.5 font-medium text-right">Recall</th>
                  <th className="px-2.5 py-1.5 font-medium text-right">FA Evts</th>
                  <th className="px-2.5 py-1.5 font-medium text-right">Latency</th>
                  <th className="px-2.5 py-1.5 font-medium text-right">Runtime</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                {liveBenchmark.map((b) => (
                  <tr
                    key={b.method}
                    onClick={() => {
                      setSelectedMethod(b.method);
                      setActiveExpId(null);
                    }}
                    className={cn(
                      'cursor-pointer transition-colors',
                      selectedMethod === b.method && !activeExpId ? 'bg-accent-soft/60' : 'hover:bg-surface/50'
                    )}
                  >
                    <td className="px-3 py-1.5 font-sans font-medium text-ink whitespace-nowrap">
                      {DETECTOR_META[b.method].label}
                      {DETECTOR_META[b.method].isApproximation && (
                        <span className="ml-1.5 text-[10px] font-normal text-ink-subtle">approx.</span>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-semibold text-accent">{formatPct(b.metrics.f1)}</td>
                    <td className="px-2.5 py-1.5 text-right font-semibold text-good">{formatPct(b.metrics.eventF1)}</td>
                    <td className="px-2.5 py-1.5 text-right text-ink">{formatPct(metricMode === 'sample' ? b.metrics.precision : b.metrics.eventPrecision)}</td>
                    <td className="px-2.5 py-1.5 text-right text-ink">{formatPct(metricMode === 'sample' ? b.metrics.recall : b.metrics.eventRecall)}</td>
                    <td className="px-2.5 py-1.5 text-right text-ink-muted">{b.metrics.falseAlarmEvents}</td>
                    <td className="px-2.5 py-1.5 text-right text-ink-muted">
                      {b.metrics.meanLatencySec !== null ? `${b.metrics.meanLatencySec.toFixed(2)}s` : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-ink-subtle">{formatNum(b.executionMs, 1)} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Saved Experiment History */}
      {datasetExperiments.length > 0 && (
        <div className="rounded-xl border border-line/75 bg-panel overflow-hidden">
          <div className="border-b border-line/65 px-4 py-2.5 text-xs font-semibold text-ink">
            Saved Experiment Runs ({datasetExperiments.length})
          </div>
          <div className="divide-y divide-line">
            {datasetExperiments.map((exp) => (
              <div
                key={exp.id}
                onClick={() => setActiveExpId(exp.id)}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-xs cursor-pointer',
                  activeExpId === exp.id ? 'bg-accent-soft/50' : 'hover:bg-surface/50'
                )}
              >
                <div className="min-w-0">
                  <div className="font-medium text-ink">{exp.name}</div>
                  <div className="font-mono text-[10px] text-ink-subtle tabular-nums">
                    {exp.channel} · {exp.method} · F1 {formatPct(exp.metrics.f1)} · P {formatPct(exp.metrics.precision)} · R {formatPct(exp.metrics.recall)}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete experiment ${exp.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteExperiment(exp.id);
                    if (activeExpId === exp.id) setActiveExpId(null);
                  }}
                  className="rounded p-1 text-ink-subtle hover:bg-surface hover:text-crit cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
