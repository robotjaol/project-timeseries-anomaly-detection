import type { ChannelQualityStats, DataQualityReport, Dataset } from '../types/workbench';
import { cleanNumeric, mean, median, quantile, stdDev } from './dsp';
import { makeId } from './utils';

const CHANNEL_PALETTE = ['#1d4ed8', '#0f766e', '#b45309', '#6d28d9', '#be123c', '#0369a1'];

export function analyzeDataQuality(dataset: Dataset): DataQualityReport {
  const n = dataset.timestamps.length;
  const seen = new Set<number>();
  let duplicateTimestampCount = 0;
  let nonMonotonicCount = 0;
  const intervals: number[] = [];

  for (let i = 0; i < n; i++) {
    const t = dataset.timestamps[i];
    if (seen.has(t)) duplicateTimestampCount++;
    seen.add(t);
    if (i > 0) {
      const dt = t - dataset.timestamps[i - 1];
      if (dt < 0) nonMonotonicCount++;
      else if (dt > 0) intervals.push(dt);
    }
  }

  const sortedDt = [...intervals].sort((a, b) => a - b);
  const nominalIntervalMs =
    sortedDt.length > 0 ? median(sortedDt) : dataset.sampleRateHz > 0 ? 1000 / dataset.sampleRateHz : 1000;
  const minIntervalMs = sortedDt[0] ?? nominalIntervalMs;
  const maxIntervalMs = sortedDt[sortedDt.length - 1] ?? nominalIntervalMs;

  let irregularIntervalCount = 0;
  for (const dt of intervals) {
    if (nominalIntervalMs > 0 && Math.abs(dt - nominalIntervalMs) / nominalIntervalMs > 0.12) {
      irregularIntervalCount++;
    }
  }

  let totalMissingValues = 0;
  const issues: DataQualityReport['issues'] = [];

  const channelStats: ChannelQualityStats[] = dataset.channels.map((ch) => {
    const arr = dataset.data[ch.key] ?? [];
    const valid = cleanNumeric(arr);
    const missingCount = Math.max(0, n - valid.length);
    totalMissingValues += missingCount;
    const avg = mean(valid);
    const sd = stdDev(valid, avg);
    const sorted = [...valid].sort((a, b) => a - b);
    const q1 = quantile(sorted, 0.25);
    const q3 = quantile(sorted, 0.75);
    const iqr = q3 - q1;
    let outlierCount = 0;
    if (iqr > 0) {
      const lo = q1 - 1.5 * iqr;
      const hi = q3 + 1.5 * iqr;
      for (const v of valid) {
        if (v < lo || v > hi) outlierCount++;
      }
    }

    if (missingCount > 0) {
      issues.push({
        severity: missingCount / Math.max(1, n) > 0.05 ? 'error' : 'warning',
        code: 'MISSING_VALUES',
        channel: ch.key,
        message: `${ch.label} contains ${missingCount} missing/null sample${missingCount === 1 ? '' : 's'} (${((missingCount / Math.max(1, n)) * 100).toFixed(1)}%).`,
      });
    }
    if (outlierCount > 0) {
      issues.push({
        severity: 'info',
        code: 'OUTLIERS_IQR',
        channel: ch.key,
        message: `${ch.label} has ${outlierCount} point${outlierCount === 1 ? '' : 's'} outside Tukey 1.5×IQR fences.`,
      });
    }

    return {
      key: ch.key,
      label: ch.label,
      type: 'numeric',
      count: n,
      missingCount,
      missingPct: n > 0 ? (missingCount / n) * 100 : 0,
      min: sorted[0] ?? 0,
      max: sorted[sorted.length - 1] ?? 0,
      mean: avg,
      std: sd,
      median: quantile(sorted, 0.5),
      outlierCount,
    };
  });

  if (duplicateTimestampCount > 0) {
    issues.push({
      severity: 'error',
      code: 'DUPLICATE_TS',
      message: `Detected ${duplicateTimestampCount} duplicate timestamp${duplicateTimestampCount === 1 ? '' : 's'}. Deduplicate before resampling or FFT.`,
    });
  }
  if (nonMonotonicCount > 0) {
    issues.push({
      severity: 'error',
      code: 'NON_MONOTONIC_TS',
      message: `Detected ${nonMonotonicCount} backward timestamp jump${nonMonotonicCount === 1 ? '' : 's'}. Sort rows chronologically.`,
    });
  }
  if (irregularIntervalCount > 0) {
    issues.push({
      severity: 'warning',
      code: 'IRREGULAR_SAMPLING',
      message: `Detected ${irregularIntervalCount} irregular sampling interval${irregularIntervalCount === 1 ? '' : 's'} deviating >12% from nominal ${nominalIntervalMs.toFixed(1)} ms.`,
    });
  }

  const totalCells = n * Math.max(1, dataset.channels.length);
  const completenessPct = totalCells > 0 ? ((totalCells - totalMissingValues) / totalCells) * 100 : 100;

  return {
    rowCount: n,
    channelCount: dataset.channels.length,
    duplicateTimestampCount,
    nonMonotonicCount,
    irregularIntervalCount,
    nominalIntervalMs,
    minIntervalMs,
    maxIntervalMs,
    totalMissingValues,
    completenessPct,
    channelStats,
    issues,
  };
}

function parseTimestampCell(raw: string, fallbackIndex: number, stepMs = 1000): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallbackIndex * stepMs;
  const num = Number(trimmed);
  if (Number.isFinite(num)) {
    // Heuristic: treat small numbers as seconds/index, large epoch ms as ms
    if (num > 1e12) return num;
    if (num > 1e9) return num * 1000;
    return 1704067200000 + num * 1000;
  }
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) return parsed;
  return 1704067200000 + fallbackIndex * stepMs;
}

export function parseCsvToDataset(filename: string, text: string): Dataset {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 3) {
    throw new Error('CSV file must include a header row and at least 2 data rows.');
  }

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]);
  const rows = lines.slice(1).map(splitLine);
  const tsIndex = headers.findIndex((h) => /time|ts|date|stamp|index|sec/i.test(h));

  const timestamps: number[] = rows.map((r, idx) =>
    tsIndex >= 0 ? parseTimestampCell(r[tsIndex] ?? '', idx, 100) : 1704067200000 + idx * 100
  );

  const numericCols: number[] = [];
  for (let c = 0; c < headers.length; c++) {
    if (c === tsIndex) continue;
    let validCount = 0;
    for (let r = 0; r < rows.length; r++) {
      const val = rows[r][c];
      if (val !== undefined && val !== '' && Number.isFinite(Number(val))) validCount++;
    }
    if (validCount >= Math.max(1, Math.floor(rows.length * 0.2))) numericCols.push(c);
  }
  if (numericCols.length === 0) {
    throw new Error('No numeric signal columns detected in CSV file.');
  }

  const data: Record<string, Array<number | null>> = {};
  const channels = numericCols.map((colIdx, i) => {
    const rawName = headers[colIdx] || `ch_${i + 1}`;
    const key = rawName.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_|_$/g, '') || `ch_${i + 1}`;
    data[key] = rows.map((r) => {
      const raw = r[colIdx];
      if (raw === undefined || raw === '' || /nan|null|none/i.test(raw)) return null;
      const num = Number(raw);
      return Number.isFinite(num) ? num : null;
    });
    return {
      key,
      label: rawName,
      unit: 'units',
      color: CHANNEL_PALETTE[i % CHANNEL_PALETTE.length],
    };
  });

  const deltas: number[] = [];
  for (let i = 1; i < timestamps.length; i++) {
    const d = timestamps[i] - timestamps[i - 1];
    if (d > 0) deltas.push(d);
  }
  const medDt = deltas.length > 0 ? median(deltas) : 100;
  const sampleRateHz = medDt > 0 ? Number((1000 / medDt).toFixed(2)) : 1;

  return {
    id: makeId('ds'),
    name: filename.replace(/\.[^.]+$/, ''),
    category: 'Imported',
    description: `Imported CSV dataset (${rows.length} rows, ${channels.length} numeric channels).`,
    sampleRateHz,
    source: 'imported',
    createdAt: new Date().toISOString(),
    timestamps,
    channels,
    data,
    groundTruth: [],
  };
}

export function parseJsonToDataset(filename: string, text: string): Dataset {
  const parsed = JSON.parse(text);
  const rows: Array<Record<string, unknown>> = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.records)
    ? parsed.records
    : Array.isArray(parsed?.data)
    ? parsed.data
    : [];

  if (rows.length < 2 || typeof rows[0] !== 'object' || rows[0] === null) {
    throw new Error('JSON must be an array of objects or contain a "data"/"records" array.');
  }

  const allKeys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const tsKey = allKeys.find((k) => /time|ts|date|stamp/i.test(k));
  const numericKeys = allKeys.filter((k) => {
    if (k === tsKey) return false;
    return rows.some((r) => typeof r[k] === 'number' && Number.isFinite(r[k] as number));
  });

  if (numericKeys.length === 0) {
    throw new Error('No numeric signal fields found in JSON dataset.');
  }

  const timestamps = rows.map((r, idx) => {
    const raw = tsKey ? r[tsKey] : undefined;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw > 1e12 ? raw : raw > 1e9 ? raw * 1000 : 1704067200000 + raw * 1000;
    }
    if (typeof raw === 'string') return parseTimestampCell(raw, idx, 100);
    return 1704067200000 + idx * 100;
  });

  const data: Record<string, Array<number | null>> = {};
  const channels = numericKeys.map((k, i) => {
    data[k] = rows.map((r) => {
      const v = r[k];
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    });
    return {
      key: k,
      label: k,
      unit: 'units',
      color: CHANNEL_PALETTE[i % CHANNEL_PALETTE.length],
    };
  });

  const deltas: number[] = [];
  for (let i = 1; i < timestamps.length; i++) {
    const d = timestamps[i] - timestamps[i - 1];
    if (d > 0) deltas.push(d);
  }
  const medDt = deltas.length > 0 ? median(deltas) : 100;
  const sampleRateHz = medDt > 0 ? Number((1000 / medDt).toFixed(2)) : 1;

  return {
    id: makeId('ds'),
    name: filename.replace(/\.[^.]+$/, ''),
    category: 'Imported',
    description: `Imported JSON dataset (${rows.length} samples, ${channels.length} channels).`,
    sampleRateHz,
    source: 'imported',
    createdAt: new Date().toISOString(),
    timestamps,
    channels,
    data,
    groundTruth: [],
  };
}
