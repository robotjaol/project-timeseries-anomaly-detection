import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Pause, Play, RotateCcw, SlidersHorizontal, Zap } from 'lucide-react';
import { EChartWrapper, getChartTheme } from '../EChartWrapper';
import { Button } from '../ui/button';
import { Label, Select, SettingsSlider } from '../ui/controls';
import { DisclosurePanel } from '../ui/disclosure';
import { SectionHeader } from '../ui/primitives';
import { cn, formatNowClock, formatNum } from '../../lib/utils';

type FaultScenario = 'none' | 'impulse' | 'load_surge' | 'bearing_wear' | 'thermal_drift';

interface LiveSample {
  seq: number;
  label: string;
  vib: number;
  current: number;
  temp: number;
  zScore: number;
  alert: boolean;
  fault: FaultScenario;
}

interface LiveAlert {
  id: number;
  time: string;
  seq: number;
  channel: string;
  value: number;
  zScore: number;
  scenario: string;
}

interface RealTimeMonitorViewProps {
  theme: 'light' | 'dark';
}

const MAX_POINTS = 140;

function seedSamples(): LiveSample[] {
  const arr: LiveSample[] = [];
  for (let i = 0; i < 60; i++) {
    const t = i * 0.25;
    arr.push({
      seq: i,
      label: `${i}`,
      vib: Number((1.85 + 0.28 * Math.sin(t * 1.3) + (Math.sin(i * 12.9) * 0.08)).toFixed(3)),
      current: Number((14.2 + 0.9 * Math.sin(t * 0.7) + (Math.cos(i * 7.1) * 0.15)).toFixed(2)),
      temp: Number((52.5 + 0.01 * i + 0.2 * Math.sin(t * 0.3)).toFixed(2)),
      zScore: 0.4,
      alert: false,
      fault: 'none',
    });
  }
  return arr;
}

export const RealTimeMonitorView: React.FC<RealTimeMonitorViewProps> = ({ theme }) => {
  const [running, setRunning] = useState(true);
  const [rateHz, setRateHz] = useState(4);
  const [noiseLevel, setNoiseLevel] = useState(0.14);
  const [thresholdZ, setThresholdZ] = useState(3.0);
  const [scenario, setScenario] = useState<FaultScenario>('none');
  const [samples, setSamples] = useState<LiveSample[]>(() => seedSamples());
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);

  const seqRef = useRef(60);
  const scenarioRef = useRef<FaultScenario>('none');
  const faultTicksRef = useRef(0);
  const noiseRef = useRef(noiseLevel);
  const threshRef = useRef(thresholdZ);

  scenarioRef.current = scenario;
  noiseRef.current = noiseLevel;
  threshRef.current = thresholdZ;

  const tokens = useMemo(() => getChartTheme(theme), [theme]);

  const triggerFault = (kind: FaultScenario) => {
    setScenario(kind);
    faultTicksRef.current = kind === 'impulse' ? 3 : 22;
  };

  useEffect(() => {
    if (!running) return;
    const intervalMs = Math.max(100, Math.round(1000 / rateHz));
    const id = window.setInterval(() => {
      const seq = seqRef.current++;
      const t = seq * 0.25;
      const nAmp = noiseRef.current;
      const n1 = (Math.random() - 0.5) * 2 * nAmp;
      const n2 = (Math.random() - 0.5) * 2 * nAmp * 1.4;

      let activeFault = scenarioRef.current;
      if (faultTicksRef.current > 0) {
        faultTicksRef.current--;
        if (faultTicksRef.current === 0 && activeFault !== 'none') {
          setScenario('none');
        }
      } else {
        activeFault = 'none';
      }

      let vib = 1.85 + 0.28 * Math.sin(t * 1.3) + n1;
      let current = 14.2 + 0.9 * Math.sin(t * 0.7) + n2;
      let temp = 52.8 + 0.25 * Math.sin(t * 0.3) + (Math.random() - 0.5) * 0.1;

      if (activeFault === 'impulse') {
        vib += 3.6;
        current += 2.1;
      } else if (activeFault === 'load_surge') {
        current += 4.5 + Math.sin(t * 2) * 0.8;
        vib += 1.1;
      } else if (activeFault === 'bearing_wear') {
        vib += 2.2 + 0.9 * Math.sin(t * 4.2);
        temp += 3.2;
      } else if (activeFault === 'thermal_drift') {
        temp += 8.5;
        vib += 0.9;
      }

      setSamples((prev) => {
        const baseline = prev.slice(-30).map((p) => p.vib);
        const avg = baseline.reduce((a, b) => a + b, 0) / Math.max(1, baseline.length);
        const variance =
          baseline.reduce((a, b) => a + (b - avg) ** 2, 0) / Math.max(1, baseline.length);
        const std = Math.max(0.18, Math.sqrt(variance));
        const z = Math.abs(vib - avg) / std;
        const alert = z >= threshRef.current;

        if (alert) {
          setAlerts((old) => [
            {
              id: seq,
              time: formatNowClock(),
              seq,
              channel: 'vibration_rms',
              value: vib,
              zScore: z,
              scenario: activeFault === 'none' ? 'stochastic spike' : activeFault,
            },
            ...old.slice(0, 29),
          ]);
        }

        const next: LiveSample = {
          seq,
          label: `${seq}`,
          vib: Number(vib.toFixed(3)),
          current: Number(current.toFixed(2)),
          temp: Number(temp.toFixed(2)),
          zScore: Number(z.toFixed(2)),
          alert,
          fault: activeFault,
        };
        return [...prev.slice(-(MAX_POINTS - 1)), next];
      });
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [running, rateHz]);

  const handleReset = () => {
    seqRef.current = 60;
    faultTicksRef.current = 0;
    setScenario('none');
    setSamples(seedSamples());
    setAlerts([]);
  };

  const chartOption = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 52, right: 52, top: 32, bottom: 26 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tokens.panel,
      borderColor: tokens.border,
      textStyle: { color: tokens.text, fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' },
    },
    legend: { top: 4, textStyle: { color: tokens.muted, fontSize: 11 } },
    xAxis: {
      type: 'category',
      data: samples.map((s) => s.label),
      axisLabel: { color: tokens.muted, fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' },
    },
    yAxis: [
      {
        type: 'value',
        name: 'mm/s',
        nameTextStyle: { color: tokens.muted, fontSize: 10 },
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { color: tokens.muted, fontSize: 10 },
      },
      {
        type: 'value',
        name: 'A',
        nameTextStyle: { color: tokens.muted, fontSize: 10 },
        splitLine: { show: false },
        axisLabel: { color: tokens.muted, fontSize: 10 },
      },
    ],
    series: [
      {
        name: 'Vibration RMS (mm/s)',
        type: 'line',
        showSymbol: false,
        yAxisIndex: 0,
        data: samples.map((s) => s.vib),
        lineStyle: { color: tokens.accent, width: 1.8 },
        markPoint: {
          symbolSize: 8,
          itemStyle: { color: tokens.crit },
          data: samples
            .map((s, idx) =>
              s.alert ? { name: `Alert #${s.seq}`, coord: [idx, s.vib] as [number, number] } : null
            )
            .filter((item): item is { name: string; coord: [number, number] } => item !== null),
        },
      },
      {
        name: 'Motor Current (A)',
        type: 'line',
        showSymbol: false,
        yAxisIndex: 1,
        data: samples.map((s) => s.current),
        lineStyle: { color: tokens.good, width: 1.4 },
      },
    ],
  }), [samples, tokens]);

  const zOption = useMemo<EChartsOption>(() => ({
    animation: false,
    grid: { left: 52, right: 20, top: 18, bottom: 24 },
    xAxis: {
      type: 'category',
      data: samples.map((s) => s.label),
      axisLabel: { color: tokens.muted, fontSize: 10 },
    },
    yAxis: {
      type: 'value',
      name: 'Z',
      nameTextStyle: { color: tokens.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: tokens.grid } },
      axisLabel: { color: tokens.muted, fontSize: 10 },
    },
    series: [
      {
        name: 'Rolling Z',
        type: 'line',
        showSymbol: false,
        data: samples.map((s) => s.zScore),
        lineStyle: { color: tokens.crit, width: 1.4 },
        markLine: {
          symbol: 'none',
          lineStyle: { type: 'dashed', color: tokens.warn, width: 1.2 },
          data: [{ yAxis: thresholdZ }],
        },
      },
    ],
  }), [samples, thresholdZ, tokens]);

  const latest = samples[samples.length - 1];

  return (
    <div className="space-y-4 anim-stagger">
      <SectionHeader
        title="Real-Time Telemetry Simulator"
        description="Local browser-generated multi-channel stream (no MQTT broker or WebSocket server required). Inject synthetic faults to verify live rolling Z-score detection."
        actions={
          <>
            <Button variant={running ? 'outline' : 'default'} size="sm" onClick={() => setRunning((r) => !r)}>
              {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{running ? 'Pause' : 'Resume'}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={handleReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Stream</span>
            </Button>
          </>
        }
      />

      {/* Stream Settings — Collapsible */}
      <DisclosurePanel
        title="Stream Settings"
        subtitle={`${rateHz} Hz · noise ${noiseLevel.toFixed(2)} · th ${thresholdZ.toFixed(1)}σ`}
        icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <Label htmlFor="rt-rate">Sampling Rate</Label>
            <Select
              id="rt-rate"
              value={String(rateHz)}
              onChange={(e) => setRateHz(Number(e.target.value))}
              className="mt-1"
            >
              <option value="1">1 Hz (slow)</option>
              <option value="2">2 Hz</option>
              <option value="4">4 Hz (default)</option>
              <option value="8">8 Hz (fast)</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="rt-noise">Noise Amplitude</Label>
            <SettingsSlider
              id="rt-noise"
              min={0.02}
              max={0.6}
              step={0.02}
              value={noiseLevel}
              onChange={setNoiseLevel}
              formatValue={(v) => v.toFixed(2)}
              className="mt-2.5"
            />
          </div>
          <div>
            <Label htmlFor="rt-thresh">Z-Score Threshold</Label>
            <SettingsSlider
              id="rt-thresh"
              min={1.8}
              max={5.0}
              step={0.1}
              value={thresholdZ}
              onChange={setThresholdZ}
              formatValue={(v) => `${v.toFixed(1)}σ`}
              className="mt-2.5"
            />
          </div>
          <div className="font-mono text-xs tabular-nums flex items-center justify-between rounded-lg bg-surface/65 px-3 py-1.5">
            <span className="text-ink-subtle">State</span>
            <span className={cn('font-semibold', running ? 'text-good' : 'text-warn')}>
              {running ? 'Streaming' : 'Paused'} · #{latest?.seq ?? 0}
            </span>
          </div>
        </div>
      </DisclosurePanel>

      {/* Fault Injection Strip (always 1 click away) */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-medium text-ink-subtle mr-1">Inject fault:</span>
        {(
          [
            ['impulse', 'Impact Spike'],
            ['load_surge', 'Load Surge'],
            ['bearing_wear', 'Bearing Wear'],
            ['thermal_drift', 'Thermal Drift'],
          ] as Array<[FaultScenario, string]>
        ).map(([key, label]) => (
          <Button
            key={key}
            variant={scenario === key ? 'destructive' : 'outline'}
            size="sm"
            onClick={() => triggerFault(key)}
          >
            <Zap className="h-3 w-3" />
            <span>{label}</span>
          </Button>
        ))}
      </div>

      {/* Unified Live Numeric Readout Strip */}
      <dl className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-line/75 bg-panel overflow-hidden divide-x divide-y divide-line/60 lg:divide-y-0">
        {[
          ['Vibration RMS', latest ? `${formatNum(latest.vib, 3)} mm/s` : '—'],
          ['Motor Current', latest ? `${formatNum(latest.current, 2)} A` : '—'],
          ['Bearing Temp', latest ? `${formatNum(latest.temp, 2)} °C` : '—'],
          ['Live Z-Score', latest ? `${formatNum(latest.zScore, 2)} σ` : '—'],
        ].map(([label, val]) => (
          <div key={label} className="px-4 py-2.5">
            <dt className="text-[10px] text-ink-subtle">{label}</dt>
            <dd
              className={cn(
                'mt-0.5 font-mono text-base font-semibold tabular-nums',
                label === 'Live Z-Score' && latest?.alert ? 'text-crit' : 'text-ink'
              )}
            >
              {val}
            </dd>
          </div>
        ))}
      </dl>

      {/* Live Plots */}
      <div className="rounded-xl border border-line/75 bg-panel p-4 space-y-2.5">
        <EChartWrapper option={chartOption} testId="rt-signal-chart" style={{ height: 245 }} />
        <div className="border-t border-line/65 pt-2.5">
          <div className="text-[11px] text-ink-muted mb-0.5">Live Rolling Z-Score (dashed = {thresholdZ.toFixed(1)}σ)</div>
          <EChartWrapper option={zOption} testId="rt-score-chart" style={{ height: 125 }} />
        </div>
      </div>

      {/* Live Alerts Feed */}
      <div className="rounded-xl border border-line/75 bg-panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-line/65 px-4 py-2.5">
          <span className="text-xs font-semibold text-ink">Triggered Live Alerts ({alerts.length})</span>
          <span className="text-[11px] text-ink-subtle">Simulated browser stream</span>
        </div>
        <div className="max-h-48 overflow-y-auto divide-y divide-line text-[11px]">
          {alerts.length === 0 ? (
            <p className="px-3 py-5 text-center text-ink-subtle">
              No live alerts triggered yet. Click a fault injection button above to test real-time detection.
            </p>
          ) : (
            alerts.map((a) => (
              <div key={`${a.id}_${a.time}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 font-mono tabular-nums">
                <span className="text-ink-subtle">{a.time} · #{a.seq}</span>
                <span className="text-ink">{a.channel} = {formatNum(a.value, 3)}</span>
                <span className="text-crit font-medium">Z = {formatNum(a.zScore, 2)}σ</span>
                <span className="font-sans text-ink-muted capitalize">{a.scenario}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
