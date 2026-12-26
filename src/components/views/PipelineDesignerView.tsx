import React, { useMemo, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Copy, LayoutTemplate, Network, Play, Plus, PlusSquare, Trash2, Unlink } from 'lucide-react';
import type {
  Dataset,
  DetectorMethod,
  PipelineConfig,
  PipelineNode,
  PipelineNodeKind,
  ValidationIssue,
} from '../../types/workbench';
import {
  autoLayoutPipeline,
  PIPELINE_NODE_SPECS,
  PIPELINE_PRESETS,
  type PipelineExecutionReport,
} from '../../lib/pipeline';
import { EChartWrapper, getChartTheme } from '../EChartWrapper';
import { Button } from '../ui/button';
import { Input, Label, Select } from '../ui/controls';
import { DisclosurePanel } from '../ui/disclosure';
import { Popover } from '../ui/popover';
import { SectionHeader } from '../ui/primitives';
import { cn, formatTimeAxis, makeId } from '../../lib/utils';

const NODE_WIDTH = 176;
const NODE_HEIGHT = 76;

interface PipelineDesignerViewProps {
  dataset: Dataset;
  theme: 'light' | 'dark';
  pipelines: PipelineConfig[];
  pipeline: PipelineConfig;
  executionReport: PipelineExecutionReport | null;
  validationIssues: ValidationIssue[];
  onSelectPipeline: (id: string) => void;
  onUpdatePipeline: (pipeline: PipelineConfig) => void;
  onDuplicatePipeline: (pipeline: PipelineConfig) => void;
  onDeletePipeline: (id: string) => void;
  onAddPipeline: (pipeline: PipelineConfig) => void;
  onRunPipeline: () => void;
}

const NODE_PALETTE_KINDS: PipelineNodeKind[] = [
  'source',
  'interpolate',
  'resample',
  'detrend',
  'normalize',
  'standardize',
  'moving_average',
  'ema',
  'median_filter',
  'lowpass',
  'highpass',
  'bandpass',
  'fft',
  'detector',
  'sink',
];

export const PipelineDesignerView: React.FC<PipelineDesignerViewProps> = ({
  dataset,
  theme,
  pipelines,
  pipeline,
  executionReport,
  validationIssues,
  onSelectPipeline,
  onUpdatePipeline,
  onDuplicatePipeline,
  onDeletePipeline,
  onAddPipeline,
  onRunPipeline,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    pipeline.nodes[0]?.id ?? null
  );
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [wirePreview, setWirePreview] = useState<{
    sourceId: string;
    x: number;
    y: number;
  } | null>(null);
  const [dragState, setDragState] = useState<{
    nodeId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  const tokens = useMemo(() => getChartTheme(theme), [theme]);
  const selectedNode = pipeline.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedResult = selectedNode ? executionReport?.results[selectedNode.id] : undefined;

  const handleAddNode = (kind: PipelineNodeKind) => {
    const spec = PIPELINE_NODE_SPECS[kind];
    const maxX = pipeline.nodes.reduce((m, n) => Math.max(m, n.x), 40);
    const newNode: PipelineNode = {
      id: makeId('node'),
      kind,
      label: spec.label,
      x: Math.min(880, maxX + 40),
      y: 120 + (pipeline.nodes.length % 3) * 48,
      params:
        kind === 'source'
          ? { channel: dataset.channels[0]?.key ?? '' }
          : { ...spec.defaultParams },
    };
    onUpdatePipeline({
      ...pipeline,
      updatedAt: new Date().toISOString(),
      nodes: [...pipeline.nodes, newNode],
    });
    setSelectedNodeId(newNode.id);
  };

  const handleDeleteNode = (id: string) => {
    onUpdatePipeline({
      ...pipeline,
      updatedAt: new Date().toISOString(),
      nodes: pipeline.nodes.filter((n) => n.id !== id),
      edges: pipeline.edges.filter((e) => e.source !== id && e.target !== id),
    });
    if (selectedNodeId === id) setSelectedNodeId(null);
    if (connectFromId === id) setConnectFromId(null);
  };

  const handleConnect = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    if (pipeline.edges.some((e) => e.source === sourceId && e.target === targetId)) return;
    onUpdatePipeline({
      ...pipeline,
      updatedAt: new Date().toISOString(),
      edges: [...pipeline.edges, { id: makeId('edge'), source: sourceId, target: targetId }],
    });
    setConnectFromId(null);
  };

  const handleRemoveEdge = (edgeId: string) => {
    onUpdatePipeline({
      ...pipeline,
      updatedAt: new Date().toISOString(),
      edges: pipeline.edges.filter((e) => e.id !== edgeId),
    });
  };

  const handleParamChange = (nodeId: string, key: string, value: string | number | boolean) => {
    onUpdatePipeline({
      ...pipeline,
      updatedAt: new Date().toISOString(),
      nodes: pipeline.nodes.map((n) =>
        n.id === nodeId ? { ...n, params: { ...n.params, [key]: value } } : n
      ),
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (wirePreview && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      setWirePreview({
        sourceId: wirePreview.sourceId,
        x: e.clientX - rect.left + canvasRef.current.scrollLeft,
        y: e.clientY - rect.top + canvasRef.current.scrollTop,
      });
      return;
    }
    if (!dragState) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    const nextX = Math.max(12, Math.min(960, dragState.origX + dx));
    const nextY = Math.max(12, Math.min(340, dragState.origY + dy));
    onUpdatePipeline({
      ...pipeline,
      nodes: pipeline.nodes.map((n) =>
        n.id === dragState.nodeId ? { ...n, x: nextX, y: nextY } : n
      ),
    });
  };

  const previewOption = useMemo<EChartsOption | null>(() => {
    if (!selectedResult) return null;
    if (selectedResult.spectrum) {
      return {
        animation: false,
        grid: { left: 48, right: 16, top: 18, bottom: 26 },
        tooltip: { trigger: 'axis', backgroundColor: tokens.panel, borderColor: tokens.border, textStyle: { color: tokens.text, fontSize: 11 } },
        xAxis: {
          type: 'category',
          data: selectedResult.spectrum.frequencies.map((f) => f.toFixed(1)),
          axisLabel: { color: tokens.muted, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: tokens.grid } },
          axisLabel: { color: tokens.muted, fontSize: 10 },
        },
        series: [
          {
            type: 'line',
            showSymbol: false,
            data: selectedResult.spectrum.magnitudes,
            lineStyle: { color: tokens.accent, width: 1.5 },
            areaStyle: { color: tokens.isDark ? 'rgba(59,130,246,0.16)' : 'rgba(29,78,216,0.08)' },
          },
        ],
      };
    }
    if (selectedResult.values && selectedResult.values.length > 0) {
      const ts = selectedResult.timestamps ?? dataset.timestamps;
      return {
        animation: false,
        grid: { left: 48, right: 16, top: 18, bottom: 26 },
        tooltip: { trigger: 'axis', backgroundColor: tokens.panel, borderColor: tokens.border, textStyle: { color: tokens.text, fontSize: 11 } },
        xAxis: {
          type: 'category',
          data: ts.map((t) => formatTimeAxis(t)),
          axisLabel: { color: tokens.muted, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: tokens.grid } },
          axisLabel: { color: tokens.muted, fontSize: 10 },
        },
        series: [
          {
            type: 'line',
            showSymbol: false,
            data: selectedResult.values,
            lineStyle: { color: tokens.accent, width: 1.4 },
            markArea:
              selectedResult.events && selectedResult.events.length > 0
                ? {
                    silent: true,
                    itemStyle: { color: tokens.isDark ? 'rgba(251,113,133,0.18)' : 'rgba(190,18,60,0.11)' },
                    data: selectedResult.events.slice(0, 18).map((ev) => [
                      { xAxis: ev.startIndex },
                      { xAxis: Math.min(selectedResult.values!.length - 1, Math.max(ev.endIndex, ev.startIndex + 1)) },
                    ] as [{ xAxis: number }, { xAxis: number }]),
                  }
                : undefined,
          },
        ],
      };
    }
    return null;
  }, [selectedResult, dataset.timestamps, tokens]);

  const errorCount = validationIssues.filter((i) => i.severity === 'error').length;

  return (
    <div className="space-y-4 anim-stagger">
      <SectionHeader
        title="Pipeline Designer"
        description="Drag nodes to arrange, drag from output ports to input ports to wire live, or auto-layout and load presets."
        actions={
          <>
            <Select
              aria-label="Select saved pipeline"
              value={pipeline.id}
              onChange={(e) => onSelectPipeline(e.target.value)}
              className="w-52 h-8"
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <Popover
              label="Pipeline presets"
              panelClassName="w-72"
              trigger={
                <Button variant="outline" size="sm">
                  <LayoutTemplate className="h-3.5 w-3.5" />
                  <span>Presets</span>
                </Button>
              }
            >
              {(close) => (
                <div className="space-y-1">
                  <div className="px-2 py-1 text-[10px] font-medium text-ink-subtle">
                    Load Template Pipeline
                  </div>
                  {PIPELINE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        const created = preset.build(
                          dataset.id,
                          dataset.channels[0]?.key ?? ''
                        );
                        onAddPipeline(created);
                        setSelectedNodeId(created.nodes[0]?.id ?? null);
                        close();
                      }}
                      className="flex w-full flex-col rounded-lg px-2.5 py-2 text-left hover:bg-surface cursor-pointer tap-press"
                    >
                      <span className="text-xs font-medium text-ink">{preset.name}</span>
                      <span className="text-[11px] text-ink-muted leading-snug mt-0.5">
                        {preset.description}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </Popover>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onUpdatePipeline(autoLayoutPipeline(pipeline))}
              title="Auto-arrange nodes left to right"
            >
              <Network className="h-3.5 w-3.5" />
              <span>Auto-Layout</span>
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => onDuplicatePipeline(pipeline)}
              title="Duplicate pipeline"
              aria-label="Duplicate pipeline"
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
            {pipelines.length > 1 && (
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => onDeletePipeline(pipeline.id)}
                title="Delete pipeline"
                aria-label="Delete pipeline"
                className="text-ink-muted hover:text-crit"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
            <Button variant="default" size="sm" onClick={onRunPipeline}>
              <Play className="h-3.5 w-3.5" />
              <span>Run Pipeline</span>
            </Button>
          </>
        }
      />

      {/* Node Add Palette — Collapsible */}
      <DisclosurePanel
        title="Add Processing Node"
        subtitle={`${NODE_PALETTE_KINDS.length} available blocks`}
        icon={<PlusSquare className="h-3.5 w-3.5" />}
        defaultOpen={false}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {NODE_PALETTE_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => handleAddNode(kind)}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface/60 px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-surface-hover cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3 w-3 text-ink-subtle" />
              <span>{PIPELINE_NODE_SPECS[kind].label}</span>
            </button>
          ))}
        </div>
      </DisclosurePanel>

      {/* Validation Banner */}
      {errorCount > 0 && (
        <div role="alert" className="rounded-xl border border-crit/35 bg-crit/6 px-3.5 py-2.5 text-xs text-crit">
          {errorCount} blocking pipeline validation error{errorCount === 1 ? '' : 's'}:{' '}
          {validationIssues
            .filter((i) => i.severity === 'error')
            .map((i) => i.message)
            .join(' · ')}
        </div>
      )}

      {/* Interactive DAG Canvas */}
      <div className="rounded-xl border border-line/75 bg-panel overflow-x-auto">
        <div
          ref={canvasRef}
          className="relative pipeline-grid-bg min-w-[1120px] h-[420px]"
          onPointerMove={handlePointerMove}
          onPointerUp={() => {
            setDragState(null);
            setWirePreview(null);
          }}
          onPointerLeave={() => {
            setDragState(null);
            setWirePreview(null);
          }}
        >
          {/* SVG bezier edges */}
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            {pipeline.edges.map((edge) => {
              const src = pipeline.nodes.find((n) => n.id === edge.source);
              const tgt = pipeline.nodes.find((n) => n.id === edge.target);
              if (!src || !tgt) return null;
              const x1 = src.x + NODE_WIDTH;
              const y1 = src.y + NODE_HEIGHT / 2;
              const x2 = tgt.x;
              const y2 = tgt.y + NODE_HEIGHT / 2;
              const cx = Math.max(40, Math.abs(x2 - x1) * 0.45);
              const srcOut = PIPELINE_NODE_SPECS[src.kind].outputType;
              const tgtIn = PIPELINE_NODE_SPECS[tgt.kind].inputType;
              const incompatible = !srcOut || !tgtIn || srcOut !== tgtIn;
              return (
                <path
                  key={edge.id}
                  d={`M ${x1} ${y1} C ${x1 + cx} ${y1}, ${x2 - cx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={incompatible ? tokens.crit : tokens.accent}
                  strokeWidth={incompatible ? 2.2 : 1.7}
                  strokeDasharray={incompatible ? '5 4' : undefined}
                />
              );
            })}
            {wirePreview && (() => {
              const src = pipeline.nodes.find((n) => n.id === wirePreview.sourceId);
              if (!src) return null;
              const x1 = src.x + NODE_WIDTH;
              const y1 = src.y + NODE_HEIGHT / 2;
              const x2 = wirePreview.x;
              const y2 = wirePreview.y;
              const cx = Math.max(36, Math.abs(x2 - x1) * 0.45);
              return (
                <path
                  d={`M ${x1} ${y1} C ${x1 + cx} ${y1}, ${x2 - cx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={tokens.accent}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  opacity={0.85}
                />
              );
            })()}
          </svg>

          {/* Draggable Nodes */}
          {pipeline.nodes.map((node) => {
            const spec = PIPELINE_NODE_SPECS[node.kind];
            const res = executionReport?.results[node.id];
            const isSelected = node.id === selectedNodeId;
            const nodeErr = validationIssues.some(
              (i) => i.nodeId === node.id && i.severity === 'error'
            );
            return (
              <div
                key={node.id}
                style={{ left: node.x, top: node.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
                className={cn(
                  'absolute flex flex-col justify-between rounded-xl border bg-panel p-2.5 select-none transition-all duration-150',
                  nodeErr
                    ? 'border-crit ring-2 ring-crit/15'
                    : isSelected
                    ? 'border-accent ring-2 ring-accent/20 shadow-sm'
                    : 'border-line-strong/80 hover:border-accent/60'
                )}
              >
                <div
                  className="flex items-start justify-between gap-1 cursor-grab active:cursor-grabbing"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedNodeId(node.id);
                    setDragState({
                      nodeId: node.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: node.x,
                      origY: node.y,
                    });
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-[10px] text-ink-subtle leading-tight">{spec.category}</div>
                    <div className="text-xs font-semibold text-ink truncate leading-snug">
                      {node.label}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between font-mono text-[10px] text-ink-subtle tabular-nums">
                  <span>{res ? `${res.sampleCount} ${node.kind === 'detector' || node.kind === 'sink' ? 'evts' : 'pts'}` : 'idle'}</span>
                  <span>{res ? `${res.executionMs}ms` : ''}</span>
                </div>

                {/* Input port button */}
                {spec.inputType && (
                  <button
                    type="button"
                    aria-label={`Connect input of ${node.label}`}
                    title={connectFromId || wirePreview ? `Release or click to link into ${node.label} (${spec.inputType})` : `Input: ${spec.inputType}`}
                    onPointerUp={(e) => {
                      if (wirePreview && wirePreview.sourceId !== node.id) {
                        e.stopPropagation();
                        handleConnect(wirePreview.sourceId, node.id);
                        setWirePreview(null);
                      }
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (connectFromId) handleConnect(connectFromId, node.id);
                    }}
                    className={cn(
                      'absolute -left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 rounded-full border-2 bg-panel cursor-pointer transition-transform',
                      (connectFromId && connectFromId !== node.id) || (wirePreview && wirePreview.sourceId !== node.id)
                        ? 'border-accent bg-accent-soft scale-125'
                        : 'border-line-strong hover:border-accent'
                    )}
                  />
                )}

                {/* Output port button */}
                {spec.outputType && (
                  <button
                    type="button"
                    aria-label={`Start connection from ${node.label}`}
                    title={`Drag or click to connect output (${spec.outputType}) to another node`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setWirePreview({
                        sourceId: node.id,
                        x: node.x + NODE_WIDTH,
                        y: node.y + NODE_HEIGHT / 2,
                      });
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConnectFromId((prev) => (prev === node.id ? null : node.id));
                    }}
                    className={cn(
                      'absolute -right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 rounded-full border-2 bg-panel cursor-crosshair transition-colors',
                      connectFromId === node.id || wirePreview?.sourceId === node.id
                        ? 'border-accent bg-accent'
                        : 'border-accent/70 hover:bg-accent-soft'
                    )}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface/40 px-3 py-1.5 text-[11px] text-ink-muted">
          <span>
            {wirePreview || connectFromId
              ? 'Connecting — drop or click a target node’s left input port to link.'
              : 'Tip: Drag node header to move · Drag from right output port to a left input port to connect.'}
          </span>
          <span className="font-mono tabular-nums text-ink-subtle">
            {executionReport?.ok
              ? `Last run: ${executionReport.totalMs} ms · ${executionReport.nodeOrder.length} nodes`
              : 'Not executed yet'}
          </span>
        </div>
      </div>

      {/* Selected Node Inspector & Intermediate Output */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-xl border border-line/75 bg-panel p-4 space-y-3">
          {selectedNode ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[10px] text-ink-subtle">
                    {PIPELINE_NODE_SPECS[selectedNode.kind].category} node
                  </div>
                  <h3 className="text-sm font-semibold text-ink">{selectedNode.label}</h3>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleDeleteNode(selectedNode.id)}
                  aria-label={`Remove node ${selectedNode.label}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
              <p className="text-[11px] text-ink-muted">
                {PIPELINE_NODE_SPECS[selectedNode.kind].description}
              </p>

              <div className="space-y-2.5 pt-1">
                <div>
                  <Label htmlFor="node-label">Node Label</Label>
                  <Input
                    id="node-label"
                    value={selectedNode.label}
                    onChange={(e) =>
                      onUpdatePipeline({
                        ...pipeline,
                        nodes: pipeline.nodes.map((n) =>
                          n.id === selectedNode.id ? { ...n, label: e.target.value } : n
                        ),
                      })
                    }
                    className="mt-1"
                  />
                </div>

                {selectedNode.kind === 'source' && (
                  <div>
                    <Label htmlFor="node-src-ch">Dataset Channel</Label>
                    <Select
                      id="node-src-ch"
                      value={String(selectedNode.params.channel || dataset.channels[0]?.key || '')}
                      onChange={(e) => handleParamChange(selectedNode.id, 'channel', e.target.value)}
                      className="mt-1"
                    >
                      {dataset.channels.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label} ({c.unit})
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                {(selectedNode.kind === 'moving_average' || selectedNode.kind === 'median_filter') && (
                  <div>
                    <Label htmlFor="node-win">Window Size</Label>
                    <Input
                      id="node-win"
                      type="number"
                      min={1}
                      max={201}
                      value={Number(selectedNode.params.windowSize ?? 9)}
                      onChange={(e) => handleParamChange(selectedNode.id, 'windowSize', Number(e.target.value))}
                      className="mt-1 font-mono tabular-nums"
                    />
                  </div>
                )}

                {selectedNode.kind === 'ema' && (
                  <div>
                    <Label htmlFor="node-alpha">Smoothing Alpha (0–1)</Label>
                    <Input
                      id="node-alpha"
                      type="number"
                      step={0.05}
                      min={0.01}
                      max={1}
                      value={Number(selectedNode.params.alpha ?? 0.25)}
                      onChange={(e) => handleParamChange(selectedNode.id, 'alpha', Number(e.target.value))}
                      className="mt-1 font-mono tabular-nums"
                    />
                  </div>
                )}

                {selectedNode.kind === 'resample' && (
                  <div>
                    <Label htmlFor="node-factor">Resample Factor (0.25–4)</Label>
                    <Input
                      id="node-factor"
                      type="number"
                      step={0.25}
                      min={0.25}
                      max={4}
                      value={Number(selectedNode.params.factor ?? 1)}
                      onChange={(e) => handleParamChange(selectedNode.id, 'factor', Number(e.target.value))}
                      className="mt-1 font-mono tabular-nums"
                    />
                  </div>
                )}

                {(selectedNode.kind === 'highpass' || selectedNode.kind === 'bandpass') && (
                  <div>
                    <Label htmlFor="node-locut">Low Cut (Hz)</Label>
                    <Input
                      id="node-locut"
                      type="number"
                      step={0.1}
                      min={0.05}
                      max={Math.max(0.2, dataset.sampleRateHz * 0.45)}
                      value={Number(selectedNode.params.lowCutHz ?? 0.4)}
                      onChange={(e) => handleParamChange(selectedNode.id, 'lowCutHz', Number(e.target.value))}
                      className="mt-1 font-mono tabular-nums"
                    />
                  </div>
                )}

                {(selectedNode.kind === 'lowpass' || selectedNode.kind === 'bandpass') && (
                  <div>
                    <Label htmlFor="node-hicut">High Cut (Hz)</Label>
                    <Input
                      id="node-hicut"
                      type="number"
                      step={0.1}
                      min={0.1}
                      max={Math.max(0.3, dataset.sampleRateHz * 0.48)}
                      value={Number(selectedNode.params.highCutHz ?? 2.5)}
                      onChange={(e) => handleParamChange(selectedNode.id, 'highCutHz', Number(e.target.value))}
                      className="mt-1 font-mono tabular-nums"
                    />
                  </div>
                )}

                {selectedNode.kind === 'fft' && (
                  <div>
                    <Label htmlFor="node-fftwin">Window Function</Label>
                    <Select
                      id="node-fftwin"
                      value={String(selectedNode.params.window ?? 'hanning')}
                      onChange={(e) => handleParamChange(selectedNode.id, 'window', e.target.value)}
                      className="mt-1"
                    >
                      <option value="hanning">Hanning</option>
                      <option value="hamming">Hamming</option>
                      <option value="blackman">Blackman</option>
                      <option value="none">Rectangular</option>
                    </Select>
                  </div>
                )}

                {selectedNode.kind === 'detector' && (
                  <>
                    <div>
                      <Label htmlFor="node-det-method">Method</Label>
                      <Select
                        id="node-det-method"
                        value={String(selectedNode.params.method ?? 'rolling_zscore')}
                        onChange={(e) => handleParamChange(selectedNode.id, 'method', e.target.value as DetectorMethod)}
                        className="mt-1"
                      >
                        <option value="rolling_zscore">Rolling Z-Score</option>
                        <option value="zscore">Global Z-Score</option>
                        <option value="iqr">IQR Fence</option>
                        <option value="moving_deviation">Moving Deviation</option>
                        <option value="isolation_forest">Isolation Forest</option>
                        <option value="mahalanobis">Mahalanobis (Multivariate)</option>
                        <option value="reconstruction_error">Reconstruction Error</option>
                      </Select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label htmlFor="node-det-sens">Sensitivity</Label>
                        <Input
                          id="node-det-sens"
                          type="number"
                          step={0.1}
                          min={0.5}
                          max={6}
                          value={Number(selectedNode.params.sensitivity ?? 3.1)}
                          onChange={(e) => handleParamChange(selectedNode.id, 'sensitivity', Number(e.target.value))}
                          className="mt-1 font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <Label htmlFor="node-det-win">Window</Label>
                        <Input
                          id="node-det-win"
                          type="number"
                          min={5}
                          max={200}
                          value={Number(selectedNode.params.windowSize ?? 32)}
                          onChange={(e) => handleParamChange(selectedNode.id, 'windowSize', Number(e.target.value))}
                          className="mt-1 font-mono tabular-nums"
                        />
                      </div>
                    </div>
                  </>
                )}

                {/* Connected Edges for this node */}
                <div className="border-t border-line pt-2.5">
                  <div className="text-[11px] font-medium text-ink-subtle mb-1">Connections</div>
                  {pipeline.edges.filter((e) => e.source === selectedNode.id || e.target === selectedNode.id).length === 0 ? (
                    <p className="text-[11px] text-ink-subtle">No edges connected.</p>
                  ) : (
                    <div className="space-y-1">
                      {pipeline.edges
                        .filter((e) => e.source === selectedNode.id || e.target === selectedNode.id)
                        .map((e) => {
                          const s = pipeline.nodes.find((n) => n.id === e.source);
                          const t = pipeline.nodes.find((n) => n.id === e.target);
                          return (
                            <div key={e.id} className="flex items-center justify-between gap-2 text-[11px] rounded bg-surface/60 px-2 py-1">
                              <span className="truncate text-ink">
                                {s?.label ?? '?'} → {t?.label ?? '?'}
                              </span>
                              <button
                                type="button"
                                aria-label="Disconnect edge"
                                onClick={() => handleRemoveEdge(e.id)}
                                className="text-ink-subtle hover:text-crit cursor-pointer"
                              >
                                <Unlink className="h-3 w-3" />
                              </button>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-ink-subtle py-6 text-center">
              Select a node on the canvas to configure parameters and inspect outputs.
            </p>
          )}
        </div>

        <div className="lg:col-span-8 rounded-xl border border-line/75 bg-panel p-4">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-ink">
              Intermediate Output Preview{selectedNode ? ` — ${selectedNode.label}` : ''}
            </span>
            {selectedResult && (
              <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                {selectedResult.outputType ?? 'sink'} · {selectedResult.sampleCount} items · {selectedResult.executionMs} ms
              </span>
            )}
          </div>
          {previewOption ? (
            <EChartWrapper option={previewOption} testId="pipeline-preview-chart" style={{ height: 220 }} />
          ) : (
            <div className="flex h-[220px] items-center justify-center rounded-lg bg-surface/50 text-xs text-ink-subtle px-4 text-center">
              Run the pipeline or select a signal or spectrum node to inspect intermediate output.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
