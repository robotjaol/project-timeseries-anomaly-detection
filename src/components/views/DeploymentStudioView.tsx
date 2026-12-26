import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, SlidersHorizontal } from 'lucide-react';
import type { DeploymentSpec, DetectorParams, PipelineConfig } from '../../types/workbench';
import { generateDeploymentArtifacts } from '../../lib/codegen';
import { Button } from '../ui/button';
import { Input, Label } from '../ui/controls';
import { DisclosurePanel } from '../ui/disclosure';
import { SectionHeader, SegmentedTabs } from '../ui/primitives';
import { downloadTextFile } from '../../lib/utils';

type ArtifactTab =
  | 'detectorPy'
  | 'apiPy'
  | 'configJson'
  | 'inputSchemaJson'
  | 'openApiYaml'
  | 'dockerfile'
  | 'readmeMd';

const ARTIFACT_META: Array<{ id: ArtifactTab; label: string; filename: string; mime: string }> = [
  { id: 'detectorPy', label: 'detector.py', filename: 'detector.py', mime: 'text/x-python' },
  { id: 'apiPy', label: 'app.py', filename: 'app.py', mime: 'text/x-python' },
  { id: 'configJson', label: 'config.json', filename: 'pipeline_config.json', mime: 'application/json' },
  { id: 'inputSchemaJson', label: 'schema.json', filename: 'input_schema.json', mime: 'application/json' },
  { id: 'openApiYaml', label: 'openapi.yaml', filename: 'openapi.yaml', mime: 'text/yaml' },
  { id: 'dockerfile', label: 'Dockerfile', filename: 'Dockerfile', mime: 'text/plain' },
  { id: 'readmeMd', label: 'README.md', filename: 'README.md', mime: 'text/markdown' },
];

interface DeploymentStudioViewProps {
  spec: DeploymentSpec;
  pipeline: PipelineConfig | undefined;
  detectorParams: DetectorParams;
  onUpdateSpec: (next: DeploymentSpec) => void;
}

export const DeploymentStudioView: React.FC<DeploymentStudioViewProps> = ({
  spec,
  pipeline,
  detectorParams,
  onUpdateSpec,
}) => {
  const [tab, setTab] = useState<ArtifactTab>('detectorPy');
  const [copied, setCopied] = useState(false);

  const syncedSpec = useMemo<DeploymentSpec>(
    () => ({ ...spec, detectorParams }),
    [spec, detectorParams]
  );

  const artifacts = useMemo(
    () => generateDeploymentArtifacts(syncedSpec, pipeline),
    [syncedSpec, pipeline]
  );

  const activeMeta = ARTIFACT_META.find((m) => m.id === tab)!;
  const activeCode = artifacts[tab];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  return (
    <div className="space-y-4 anim-stagger">
      <SectionHeader
        title="Deployment Studio"
        description="Package the active pipeline and detector configuration into standalone-service specifications. All artifacts below are generated templates and have NOT been deployed."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={handleCopy}>
              {copied ? <Check className="h-3.5 w-3.5 text-good" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy File'}</span>
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={() => downloadTextFile(activeMeta.filename, activeCode, activeMeta.mime)}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download {activeMeta.filename}</span>
            </Button>
          </>
        }
      />

      {/* Honest Template Notice */}
      <div className="rounded-xl border border-line/75 bg-surface/55 px-4 py-2.5 text-xs text-ink-muted">
        <strong className="font-semibold text-ink">Template Specification Only:</strong> SigLab Workbench runs completely client-side. No Docker container, FastAPI endpoint, or cloud service has been built, executed, or deployed.
      </div>

      {/* Specification Metadata Form — Collapsible */}
      <DisclosurePanel
        title="Service Metadata"
        subtitle={`${spec.serviceSlug} · ${spec.samplingRateHz} Hz · window ${spec.batchWindow}`}
        icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
        defaultOpen={false}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <Label htmlFor="dep-name">Service Display Name</Label>
            <Input
              id="dep-name"
              value={spec.name}
              onChange={(e) => onUpdateSpec({ ...spec, name: e.target.value, updatedAt: new Date().toISOString() })}
              className="mt-1"
            />
          </div>
          <div>
            <Label htmlFor="dep-slug">Service Slug</Label>
            <Input
              id="dep-slug"
              value={spec.serviceSlug}
              onChange={(e) =>
                onUpdateSpec({
                  ...spec,
                  serviceSlug: e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
                  updatedAt: new Date().toISOString(),
                })
              }
              className="mt-1 font-mono"
            />
          </div>
          <div>
            <Label htmlFor="dep-fs">Sampling Rate (Hz)</Label>
            <Input
              id="dep-fs"
              type="number"
              min={0.1}
              step={0.5}
              value={spec.samplingRateHz}
              onChange={(e) => onUpdateSpec({ ...spec, samplingRateHz: Number(e.target.value) || 10 })}
              className="mt-1 font-mono tabular-nums"
            />
          </div>
          <div>
            <Label htmlFor="dep-win">Batch Window (samples)</Label>
            <Input
              id="dep-win"
              type="number"
              min={8}
              max={4096}
              value={spec.batchWindow}
              onChange={(e) => onUpdateSpec({ ...spec, batchWindow: Number(e.target.value) || 128 })}
              className="mt-1 font-mono tabular-nums"
            />
          </div>
        </div>
      </DisclosurePanel>

      {/* Generated Code Viewer */}
      <div className="rounded-xl border border-line/75 bg-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/65 bg-panel px-4 py-2.5">
          <div className="overflow-x-auto">
            <SegmentedTabs
              value={tab}
              onChange={setTab}
              items={ARTIFACT_META.map((m) => ({ value: m.id, label: m.label }))}
            />
          </div>
          <span className="font-mono text-[10px] text-ink-subtle whitespace-nowrap">
            {activeCode.split('\n').length} lines · {detectorParams.method}
          </span>
        </div>

        <pre className="max-h-[460px] overflow-auto p-4 font-mono text-[11px] leading-relaxed text-ink bg-panel">
          <code>{activeCode}</code>
        </pre>
      </div>

      {/* Export All Spec Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/75 bg-panel px-4 py-3 text-xs">
        <span className="text-ink-muted">
          Export full JSON bundle containing service config, detector hyperparameters, and active pipeline graph.
        </span>
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            downloadTextFile(
              `${spec.serviceSlug}_bundle.json`,
              JSON.stringify({ spec: syncedSpec, pipeline, artifacts }, null, 2),
              'application/json'
            )
          }
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download Spec Bundle (.json)</span>
        </Button>
      </div>
    </div>
  );
};
