import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Maximize2, SlidersHorizontal } from 'lucide-react';
import type { Dataset } from '../../types/workbench';
import { computeSummaryStats, linearInterpolate } from '../../lib/dsp';
import {
  correlationMatrix,
  covarianceMatrix,
  crossCorrelationLags,
  rollingCorrelation,
} from '../../lib/multivariate';
import { EChartWrapper, getChartTheme } from '../EChartWrapper';
import { Input, Label, Select } from '../ui/controls';
import { DisclosurePanel } from '../ui/disclosure';
import { ChartFocusModal } from '../ui/loading';
import { SectionHeader } from '../ui/primitives';
import { formatNum, formatTimeAxis } from '../../lib/utils';

interface MultivariateViewProps {
  dataset: Dataset;
  theme: 'light' | 'dark';
}

export const MultivariateView: React.FC<MultivariateViewProps> = ({ dataset, theme }) => {
  const keys = dataset.channels.map((c) => c.key);
  const [chA, setChA] = useState(keys[0] ?? '');
  const [chB, setChB] = useState(keys[1] ?? keys[0] ?? '');
  const [rollWin, setRollWin] = useState(60);
  const [maxLag, setMaxLag] = useState(35);
  const [heatmapFocus, setHeatmapFocus] = useState(false);

  const tokens = useMemo(() => getChartTheme(theme), [theme]);

  const safeA = keys.includes(chA) ? chA : keys[0];
  const safeB = keys.includes(chB) ? chB : keys[1] ?? keys[0];

  const seriesMap = useMemo(() => {
    const out: Record<string, number[]> = {};
    for (const c of dataset.channels) {
      out[c.key] = linearInterpolate(dataset.data[c.key] ?? []);
    }
    return out;
  }, [dataset]);

  const corrMat = useMemo(() => correlationMatrix(seriesMap, keys), [seriesMap, keys]);
  const covMat = useMemo(() => covarianceMatrix(seriesMap, keys), [seriesMap, keys]);

  const rollCorr = useMemo(
    () => rollingCorrelation(seriesMap[safeA] ?? [], seriesMap[safeB] ?? [], rollWin),
    [seriesMap, safeA, safeB, rollWin]
  );

  const lagData = useMemo(
    () => crossCorrelationLags(seriesMap[safeA] ?? [], seriesMap[safeB] ?? [], maxLag),
    [seriesMap, safeA, safeB, maxLag]
  );

  const features = useMemo(
    () =>
      dataset.channels.map((c) => ({
        meta: c,
        stats: computeSummaryStats(dataset.data[c.key] ?? [], dataset.sampleRateHz),
      })),
    [dataset]
  );

  const heatmapOption = useMemo<EChartsOption>(() => {
    const labels = dataset.channels.map((c) => c.label);
    const data: Array<[number, number, number]> = [];
    corrMat.forEach((row, i) => {
      row.forEach((val, j) => {
        data.push([j, i, Number(val.toFixed(3))]);
      });
    });
    return {
      animation: false,
      grid: { left: 108, right: 20, top: 14, bottom: 64 },
      tooltip: {
        position: 'top',
        backgroundColor: tokens.panel,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
        formatter: (params: unknown) => {
          const p = params as { value: [number, number, number] };
          return `${labels[p.value[1]]} × ${labels[p.value[0]]}: r = ${p.value[2].toFixed(3)}`;
        },
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLabel: { color: tokens.muted, fontSize: 10, rotate: 18 },
      },
      yAxis: {
        type: 'category',
        data: labels,
        axisLabel: { color: tokens.muted, fontSize: 10 },
      },
      visualMap: {
        min: -1,
        max: 1,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 4,
        itemWidth: 10,
        itemHeight: 110,
        textStyle: { color: tokens.muted, fontSize: 10 },
        inRange: {
          color: ['#be123c', tokens.isDark ? '#1e293b' : '#f1f5f9', '#1d4ed8'],
        },
      },
      series: [
        {
          type: 'heatmap',
          data,
          label: {
            show: true,
            fontSize: 11,
            fontFamily: 'IBM Plex Mono, monospace',
            color: tokens.text,
          },
        },
      ],
    };
  }, [corrMat, dataset.channels, tokens]);

  const rollOption = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 48, right: 16, top: 20, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tokens.panel,
      borderColor: tokens.border,
      textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
    },
    xAxis: {
      type: 'category',
      data: dataset.timestamps.map((t) => formatTimeAxis(t)),
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    yAxis: {
      type: 'value',
      min: -1,
      max: 1,
      splitLine: { lineStyle: { color: tokens.grid } },
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    series: [
      {
        name: 'Rolling r',
        type: 'line',
        showSymbol: false,
        data: rollCorr.map((v) => (v === null ? null : Number(v.toFixed(3)))),
        lineStyle: { color: tokens.accent, width: 1.6 },
        markLine: {
          symbol: 'none',
          lineStyle: { color: tokens.muted, type: 'dashed', width: 1 },
          data: [{ yAxis: 0 }],
        },
      },
    ],
  }), [rollCorr, dataset.timestamps, tokens]);

  const lagOption = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 48, right: 16, top: 20, bottom: 32 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tokens.panel,
      borderColor: tokens.border,
      textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
    },
    xAxis: {
      type: 'category',
      name: 'Lag (samples)',
      nameLocation: 'middle',
      nameGap: 20,
      nameTextStyle: { color: tokens.muted, fontSize: 10 },
      data: lagData.lags,
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    yAxis: {
      type: 'value',
      min: -1,
      max: 1,
      splitLine: { lineStyle: { color: tokens.grid } },
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    series: [
      {
        name: 'Cross-corr',
        type: 'bar',
        data: lagData.values.map((v, i) => ({
          value: v,
          itemStyle: {
            color: lagData.lags[i] === lagData.peakLag ? tokens.warn : tokens.accent,
          },
        })),
      },
    ],
  }), [lagData, tokens]);

  const scatterOption = useMemo<EChartsOption>(() => {
    const a = seriesMap[safeA] ?? [];
    const b = seriesMap[safeB] ?? [];
    const step = Math.max(1, Math.floor(a.length / 450));
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < a.length; i += step) {
      pts.push([Number(a[i].toFixed(3)), Number(b[i].toFixed(3))]);
    }
    const metaA = dataset.channels.find((c) => c.key === safeA);
    const metaB = dataset.channels.find((c) => c.key === safeB);
    return {
      animation: false,
      grid: { left: 54, right: 20, top: 20, bottom: 38 },
      tooltip: {
        trigger: 'item',
        backgroundColor: tokens.panel,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
      },
      xAxis: {
        type: 'value',
        name: metaA?.label,
        nameLocation: 'middle',
        nameGap: 24,
        nameTextStyle: { color: tokens.muted, fontSize: 10 },
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { color: tokens.muted, fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        name: metaB?.label,
        nameTextStyle: { color: tokens.muted, fontSize: 10 },
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { color: tokens.muted, fontSize: 10 },
      },
      series: [
        {
          type: 'scatter',
          symbolSize: 5,
          itemStyle: { color: tokens.accent, opacity: 0.65 },
          data: pts,
        },
      ],
    };
  }, [seriesMap, safeA, safeB, dataset.channels, tokens]);

  return (
    <div className="space-y-4 anim-stagger">
      <SectionHeader
        title="Multivariate Analysis"
        description="Inspect cross-channel Pearson correlation, covariance, rolling coupling, lag lead-time, pairwise scatter relationships, and extracted spectral/time features."
      />

      {/* Pair Selector — Collapsible */}
      <DisclosurePanel
        title="Pair & Lag Settings"
        subtitle={`${safeA} × ${safeB} · peak lag ${lagData.peakLag} (r=${formatNum(lagData.peakCorr, 2)})`}
        icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
        defaultOpen={false}
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <Label htmlFor="mv-cha">Channel A (reference)</Label>
            <Select id="mv-cha" value={safeA} onChange={(e) => setChA(e.target.value)} className="mt-1">
              {dataset.channels.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-48">
            <Label htmlFor="mv-chb">Channel B (comparison)</Label>
            <Select id="mv-chb" value={safeB} onChange={(e) => setChB(e.target.value)} className="mt-1">
              {dataset.channels.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-28">
            <Label htmlFor="mv-win">Rolling Window</Label>
            <Input
              id="mv-win"
              type="number"
              min={10}
              max={250}
              value={rollWin}
              onChange={(e) => setRollWin(Math.max(10, Number(e.target.value) || 60))}
              className="mt-1 font-mono tabular-nums"
            />
          </div>
          <div className="w-24">
            <Label htmlFor="mv-lag">Max Lag</Label>
            <Input
              id="mv-lag"
              type="number"
              min={5}
              max={120}
              value={maxLag}
              onChange={(e) => setMaxLag(Math.max(5, Number(e.target.value) || 35))}
              className="mt-1 font-mono tabular-nums"
            />
          </div>
        </div>
      </DisclosurePanel>

      {/* Heatmap + Scatter */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 rounded-xl border border-line/75 bg-panel p-4">
          <div className="flex items-center justify-between mb-1.5">
            <div className="text-xs font-semibold text-ink">Pearson Correlation Matrix</div>
            <button
              type="button"
              onClick={() => setHeatmapFocus(true)}
              title="Expand correlation heatmap in focus mode"
              aria-label="Expand correlation heatmap in focus mode"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-subtle hover:bg-surface hover:text-ink cursor-pointer tap-press"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <EChartWrapper option={heatmapOption} testId="mv-heatmap-chart" style={{ height: 255 }} />
        </div>
        <div className="lg:col-span-6 rounded-xl border border-line/75 bg-panel p-4">
          <div className="text-xs font-semibold text-ink mb-1.5">Pairwise Scatter Relationship</div>
          <EChartWrapper option={scatterOption} testId="mv-scatter-chart" style={{ height: 255 }} />
        </div>
      </div>

      {/* Rolling Correlation + Lag Cross-Correlation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 rounded-xl border border-line/75 bg-panel p-4">
          <div className="text-xs font-semibold text-ink mb-1.5">Rolling Correlation (window = {rollWin})</div>
          <EChartWrapper option={rollOption} testId="mv-rolling-chart" style={{ height: 205 }} />
        </div>
        <div className="lg:col-span-6 rounded-xl border border-line/75 bg-panel p-4">
          <div className="text-xs font-semibold text-ink mb-1.5">Cross-Correlation Lag Profile</div>
          <EChartWrapper option={lagOption} testId="mv-lag-chart" style={{ height: 205 }} />
        </div>
      </div>

      {/* Covariance Matrix & Feature Extraction Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-xl border border-line/75 bg-panel overflow-hidden">
          <div className="border-b border-line/65 px-4 py-2.5 text-xs font-semibold text-ink">
            Covariance Matrix
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px] font-mono tabular-nums">
              <thead className="bg-surface text-ink-subtle border-b border-line">
                <tr>
                  <th className="px-2.5 py-1.5 text-left font-sans font-medium">Channel</th>
                  {dataset.channels.map((c) => (
                    <th key={c.key} className="px-2.5 py-1.5 text-right font-medium truncate max-w-[80px]">
                      {c.key.slice(0, 8)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {covMat.map((row, i) => (
                  <tr key={dataset.channels[i].key}>
                    <td className="px-2.5 py-1.5 font-sans text-ink whitespace-nowrap">
                      {dataset.channels[i].label}
                    </td>
                    {row.map((val, j) => (
                      <td key={j} className="px-2.5 py-1.5 text-right text-ink-muted">
                        {formatNum(val, 2)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-line/75 bg-panel overflow-hidden">
          <div className="border-b border-line/65 px-4 py-2.5 text-xs font-semibold text-ink">
            Extracted Time & Spectral Features
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px] font-mono tabular-nums">
              <thead className="bg-surface text-ink-subtle border-b border-line">
                <tr>
                  <th className="px-3 py-1.5 text-left font-sans font-medium">Channel</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">RMS</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Crest</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Skew</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Kurtosis</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Dom Hz</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Entropy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {features.map(({ meta, stats }) => (
                  <tr key={meta.key}>
                    <td className="px-3 py-1.5 font-sans font-medium text-ink whitespace-nowrap">
                      {meta.label}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-ink">{formatNum(stats.rms, 2)}</td>
                    <td className="px-2.5 py-1.5 text-right text-ink">{formatNum(stats.crestFactor, 2)}</td>
                    <td className="px-2.5 py-1.5 text-right text-ink-muted">{formatNum(stats.skewness, 2)}</td>
                    <td className="px-2.5 py-1.5 text-right text-ink-muted">{formatNum(stats.kurtosis, 2)}</td>
                    <td className="px-2.5 py-1.5 text-right text-accent">
                      {stats.dominantFrequencyHz !== null ? stats.dominantFrequencyHz.toFixed(2) : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-ink-muted">
                      {stats.spectralEntropy !== null ? formatNum(stats.spectralEntropy, 3) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <ChartFocusModal
        open={heatmapFocus}
        title="Pearson Correlation Matrix — Focus View"
        subtitle={`${dataset.name} · ${dataset.channels.length} channels`}
        onClose={() => setHeatmapFocus(false)}
      >
        <EChartWrapper
          option={heatmapOption}
          testId="mv-heatmap-focus-chart"
          style={{ height: '100%', minHeight: 420 }}
        />
      </ChartFocusModal>
    </div>
  );
};
