import type { DeploymentSpec, PipelineConfig } from '../types/workbench';

export interface GeneratedArtifacts {
  detectorPy: string;
  apiPy: string;
  configJson: string;
  inputSchemaJson: string;
  openApiYaml: string;
  dockerfile: string;
  readmeMd: string;
}

export function generateDeploymentArtifacts(
  spec: DeploymentSpec,
  pipeline: PipelineConfig | undefined
): GeneratedArtifacts {
  const params = spec.detectorParams;
  const steps = pipeline
    ? pipeline.nodes
        .filter((n) => n.kind !== 'source' && n.kind !== 'sink')
        .map((n) => ({
          id: n.id,
          kind: n.kind,
          label: n.label,
          params: n.params,
        }))
    : [];

  const configObj = {
    service: {
      name: spec.serviceSlug,
      display_name: spec.name,
      version: spec.version,
      runtime: spec.runtime,
      deployment_state: 'template_only_not_deployed',
    },
    stream: {
      sampling_rate_hz: spec.samplingRateHz,
      batch_window_samples: spec.batchWindow,
      target_channel: params.channel,
    },
    pipeline_steps: steps,
    detector: {
      method: params.method,
      sensitivity: params.sensitivity,
      window_size: params.windowSize,
      contamination: params.contamination,
      lower_threshold: params.lowerThreshold,
      upper_threshold: params.upperThreshold,
      min_collective_length: params.minCollectiveLength,
    },
  };

  const configJson = JSON.stringify(configObj, null, 2);

  const inputSchemaJson = JSON.stringify(
    {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      title: `${spec.name} Request Schema`,
      type: 'object',
      required: ['device_id', 'sampling_rate_hz', 'samples'],
      properties: {
        device_id: { type: 'string', example: 'motor-line3-drive-01' },
        sampling_rate_hz: { type: 'number', minimum: 0.01, default: spec.samplingRateHz },
        samples: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['timestamp', params.channel],
            properties: {
              timestamp: { type: 'string', format: 'date-time' },
              [params.channel]: { type: ['number', 'null'] },
            },
          },
        },
      },
    },
    null,
    2
  );

  const detectorPy = `"""
Generated template — NOT deployed or verified in production.
Service: ${spec.name} (${spec.serviceSlug})
Detector method: ${params.method}
"""
from __future__ import annotations
from dataclasses import dataclass
from typing import List, Optional, Dict, Any
import math
import statistics


@dataclass
class DetectorConfig:
    channel: str = "${params.channel}"
    method: str = "${params.method}"
    sensitivity: float = ${params.sensitivity}
    window_size: int = ${params.windowSize}
    contamination: float = ${params.contamination}
    lower_threshold: float = ${params.lowerThreshold}
    upper_threshold: float = ${params.upperThreshold}
    min_collective_length: int = ${params.minCollectiveLength}


def linear_interpolate(values: List[Optional[float]]) -> List[float]:
    n = len(values)
    if n == 0:
        return []
    out = [0.0] * n
    first_valid = next((i for i, v in enumerate(values) if v is not None), -1)
    if first_valid == -1:
        return out
    for i in range(first_valid + 1):
        out[i] = float(values[first_valid])  # type: ignore[arg-type]
    prev = first_valid
    for i in range(first_valid + 1, n):
        if values[i] is not None:
            curr = float(values[i])  # type: ignore[arg-type]
            out[i] = curr
            span = i - prev
            if span > 1:
                for k in range(1, span):
                    out[prev + k] = out[prev] + (curr - out[prev]) * (k / span)
            prev = i
    for i in range(prev + 1, n):
        out[i] = out[prev]
    return out


def score_series(raw_values: List[Optional[float]], cfg: DetectorConfig) -> Dict[str, Any]:
    values = linear_interpolate(raw_values)
    n = len(values)
    if n == 0:
        return {"scores": [], "flags": [], "threshold": cfg.sensitivity}

    avg = statistics.fmean(values)
    sd = statistics.pstdev(values) or 1e-9
    scores: List[float] = [0.0] * n
    flags: List[bool] = [False] * n
    threshold = cfg.sensitivity

    if cfg.method == "threshold":
        threshold = 1.0
        for i, v in enumerate(values):
            if v > cfg.upper_threshold:
                scores[i] = 1.0 + (v - cfg.upper_threshold) / sd
                flags[i] = True
            elif v < cfg.lower_threshold:
                scores[i] = 1.0 + (cfg.lower_threshold - v) / sd
                flags[i] = True
    elif cfg.method == "zscore":
        for i, v in enumerate(values):
            z = abs(v - avg) / sd
            scores[i] = z
            flags[i] = z >= threshold
    else:
        # Rolling baseline score (default for rolling_zscore / adaptive pipelines)
        w = max(4, min(n, cfg.window_size))
        for i, v in enumerate(values):
            ref_end = max(1, i)
            ref_start = max(0, ref_end - w)
            seg = values[ref_start:ref_end]
            mu = statistics.fmean(seg)
            sigma = max(statistics.pstdev(seg) if len(seg) > 1 else sd, sd * 0.12)
            z = abs(v - mu) / sigma
            scores[i] = round(z, 4)
            flags[i] = i >= 3 and z >= threshold

    return {
        "channel": cfg.channel,
        "method": cfg.method,
        "threshold": threshold,
        "scores": scores,
        "flags": flags,
        "flagged_count": sum(1 for f in flags if f),
    }
`;

  const apiPy = `"""
FastAPI service template generated by SigLab Workbench.
NOTE: This is a downloadable reference template; no server has been deployed.
"""
from fastapi import FastAPI
from pydantic import BaseModel, Field
from typing import List, Optional
from detector import DetectorConfig, score_series

app = FastAPI(title="${spec.name}", version="${spec.version}")
CFG = DetectorConfig()


class TelemetryPoint(BaseModel):
    timestamp: str
    value: Optional[float] = Field(None, alias="${params.channel}")


class PredictRequest(BaseModel):
    device_id: str
    sampling_rate_hz: float = ${spec.samplingRateHz}
    samples: List[TelemetryPoint]


@app.get("/health")
def health():
    return {"status": "ok", "service": "${spec.serviceSlug}", "method": CFG.method}


@app.post("/v1/detect")
def detect(req: PredictRequest):
    series = [s.value for s in req.samples]
    result = score_series(series, CFG)
    return {
        "device_id": req.device_id,
        "sample_count": len(series),
        **result,
    }
`;

  const openApiYaml = `openapi: 3.1.0
info:
  title: ${spec.name}
  version: "${spec.version}"
  description: >
    Standalone anomaly detection service specification generated from the
    browser workbench. Template only — not currently deployed.
paths:
  /health:
    get:
      summary: Liveness check
      responses:
        "200":
          description: Service template alive
  /v1/detect:
    post:
      summary: Score a batch window for anomalies
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [device_id, samples]
              properties:
                device_id:
                  type: string
                  example: motor-line3-drive-01
                sampling_rate_hz:
                  type: number
                  default: ${spec.samplingRateHz}
                samples:
                  type: array
                  items:
                    type: object
                    required: [timestamp, ${params.channel}]
                    properties:
                      timestamp:
                        type: string
                        format: date-time
                      ${params.channel}:
                        type: number
                        nullable: true
      responses:
        "200":
          description: Anomaly scores and boolean flags
`;

  const dockerfile = `# Generated template — test locally before production use
FROM python:3.11-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \\
    PYTHONUNBUFFERED=1

RUN pip install --no-cache-dir fastapi uvicorn pydantic

COPY detector.py app.py pipeline_config.json ./

EXPOSE 8080
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080"]
`;

  const readmeMd = `# ${spec.name}

> **Template Status:** Generated specification only. No container or cloud endpoint has been deployed from this browser session.

## Summary
- **Service slug:** \`${spec.serviceSlug}\`
- **Target channel:** \`${params.channel}\`
- **Sampling rate:** ${spec.samplingRateHz} Hz (batch window: ${spec.batchWindow} samples)
- **Detector:** \`${params.method}\` (sensitivity: ${params.sensitivity}, window: ${params.windowSize})
- **Pipeline steps:** ${steps.length > 0 ? steps.map((s) => s.label).join(' → ') : 'Direct scoring'}

## Local Execution Steps
1. Save \`detector.py\`, \`app.py\`, \`pipeline_config.json\`, and \`Dockerfile\` into one directory.
2. Build image:
   \`\`\`bash
   docker build -t ${spec.serviceSlug}:${spec.version} .
   \`\`\`
3. Run locally:
   \`\`\`bash
   docker run --rm -p 8080:8080 ${spec.serviceSlug}:${spec.version}
   \`\`\`
4. Test with curl:
   \`\`\`bash
   curl -X POST http://localhost:8080/v1/detect \\
     -H "Content-Type: application/json" \\
     -d '{"device_id":"motor-01","samples":[{"timestamp":"2026-12-26T06:00:00Z","${params.channel}":1.9}]}'
   \`\`\`
`;

  return {
    detectorPy,
    apiPy,
    configJson,
    inputSchemaJson,
    openApiYaml,
    dockerfile,
    readmeMd,
  };
}
