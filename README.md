# SigLab Workbench

**An interactive, 100% client-side Time-Series Signal Processing & Anomaly Detection Workbench** built for reliability diagnostics engineers and data scientists who want to explore multi-channel telemetry, prototype DSP pipelines visually, benchmark anomaly detectors against ground truth, and export standalone service templates — directly in the browser with zero backend or external APIs.

![SigLab Workbench — Signal Workbench](docs/screenshots/01-signal-workbench.png)

> **Privacy & Execution Guarantee:** All signal processing, FFT/STFT computation, anomaly scoring, benchmarking, and CSV/JSON parsing run strictly inside your browser using TypeScript. No data leaves your machine. Generated deployment artifacts are template specifications only and are **not** deployed automatically.

---

## Key Highlights

- **8 Integrated Engineering Workspaces** connected by a toggleable guided workflow bar (`Data → Signals → Pipeline → Detect → Evaluate → Deploy`), collapsible icon rail, resizable split panes, and a `⌘K` / `Ctrl+K` command palette.
- **Zero-Phase IIR Filtering & Time-Frequency Analysis** — Butterworth Lowpass, Highpass, and Bandpass filters (forward-backward biquad), windowed Radix-2 FFT spectra, and interactive STFT Spectrogram waterfall heatmaps.
- **Multivariate & Event-Level Anomaly Detection** — 8 browser-executed detectors including regularized **Mahalanobis Distance** across all channels, Rolling Z-Score, Tukey IQR, Isolation Forest, and Reconstruction Error, evaluated with **both sample-level and event-level Precision / Recall / F1**.
- **Interactive DAG Pipeline Designer** — Drag-and-drop node canvas with live drag-to-connect bezier wires, topological auto-layout, type-safe port validation, intermediate output previews, and one-click preset templates.
- **Calm Light & Dark Engineering UI** — Compositor-only spring transitions (`transform` + `opacity`, honoring `prefers-reduced-motion`), fullscreen chart Focus Mode, minimalist boot splash, skeleton transitions, and `localStorage` persistence.

---

## Feature Tour & Screenshots

### 1. Signal Workbench & STFT Spectrogram
Synchronized multi-channel time-series plots with zooming, panning, box-zoom, rolling ±2σ envelopes, anomaly markers, event annotations, CSV export, and fullscreen Focus Mode. Supports resampling, linear interpolation, min-max normalization, Z-standardization, moving average, EMA, median filtering, linear detrending, and zero-phase Butterworth **Lowpass / Highpass / Bandpass** filters.

![STFT Spectrogram Waterfall](docs/screenshots/02-stft-spectrogram.png)

### 2. Data Explorer & Quality Audit
Import local **CSV** or **JSON** time-series files or switch between bundled industrial sample datasets (`Industrial Motor — Line 3 Drive`, plus electrical/machining/synthetic telemetry). Automatically audits missing values, duplicate timestamps, irregular sampling intervals, non-monotonic time axes, and per-channel outliers.

![Data Explorer](docs/screenshots/03-data-explorer.png)

### 3. Visual Pipeline Designer
Construct directed acyclic processing workflows (DAGs) with 15 node blocks covering ingestion, preprocessing, FIR/IIR filters, FFT transforms, anomaly detectors, and alert sinks.

- Drag directly from an output port to an input port with a live bezier wire preview (or click-to-connect).
- One-click **Auto-Layout** (topological longest-path column arrangement).
- Built-in **Presets** popover (*Bearing Fault Despike + IQR*, *Bandpass Vibration Diagnostics*, *Lowpass Trend + Isolation Forest*) that immediately load, lay out, and execute.
- Live type-checking catches dangling wires, cycles, and incompatible port types (`timeseries` / `spectrum` / `events`).

![Pipeline Designer](docs/screenshots/04-pipeline-designer.png)

### 4. Anomaly Detection Studio
Configure sensitivity, window sizes, contamination rates, and threshold limits across 8 algorithms. Detected events are overlaid directly on the waveform and synchronized anomaly score timeline, categorized as **Point**, **Contextual**, or **Collective**, and paired with an Event Explorer for triage (`Open`, `Investigating`, `Confirmed`, `Dismissed`) and engineer notes.

![Anomaly Detection Studio — Mahalanobis Multivariate](docs/screenshots/05-anomaly-studio.png)

### 5. Experiment Studio (Sample-Level & Event-Level F1)
Compare algorithms head-to-head against embedded synthetic ground truth with browser-computed metrics, threshold sensitivity sweeps, confusion matrices, detection latency, and downloadable CSV reports. Toggle seamlessly between **Sample-Level** and **Event-Level** Precision, Recall, F1, and false-alarm event counts.

![Experiment Studio — Event-Level F1 Comparison](docs/screenshots/06-experiment-studio.png)

### 6. Multivariate Analysis
Explore cross-channel coupling with a Pearson correlation heatmap (with Focus Mode), pairwise scatter plots, rolling window correlation, cross-correlation lag profiles, covariance matrices, and extracted time/spectral feature tables (RMS, crest factor, skewness, kurtosis, dominant frequency, spectral entropy).

![Multivariate Analysis](docs/screenshots/07-multivariate-analysis.png)

### 7. Real-Time Telemetry Simulator (Dark Theme)
Test live rolling Z-score alerting against a local browser-generated multi-channel stream with one-click synthetic fault injection (*Impact Spike*, *Load Surge*, *Bearing Wear*, *Thermal Drift*). No MQTT broker or WebSocket backend required.

![Real-Time Telemetry Simulator — Dark Theme](docs/screenshots/08-realtime-dark.png)

### 8. Deployment Studio (Template Specifications)
Generate downloadable standalone-service starter artifacts synced to your active pipeline and detector settings: `detector.py`, `app.py` (FastAPI), `config.json`, `schema.json`, `openapi.yaml`, `Dockerfile`, and a full JSON spec bundle. Artifacts are **templates only** and are clearly marked as not deployed.

![Deployment Studio](docs/screenshots/09-deployment-studio.png)

---

## Algorithms & Computation Matrix

| Category | Algorithm / Operation | Execution |
| :--- | :--- | :--- |
| **Preprocessing** | Linear Interpolation, Uniform Resampling, Linear Detrend, Min-Max Normalize, Z-Standardize | Exact (browser) |
| **Smoothing & Impulse** | Moving Average (Boxcar), Exponential Smoothing (EMA), Median Filter, Rolling Mean/Std | Exact (browser) |
| **IIR Frequency Filters** | Zero-phase forward-backward 2nd-order Butterworth Lowpass, Highpass, Bandpass | Exact (browser) |
| **Spectral Analysis** | Iterative Cooley-Tukey Radix-2 FFT (Hanning, Hamming, Blackman, Rect), PSD, Spectral Entropy, STFT Spectrogram | Exact (browser) |
| **Anomaly Detection** | Statistical Threshold, Global Z-Score, Rolling Z-Score, Tukey IQR Fence, Moving-Window Deviation, **Regularized Mahalanobis Distance (multivariate)** | Exact (browser) |
| **ML-Style Scoring** | Isolation Forest (2D feature space), Lag-Window Reconstruction Error | Lightweight browser approximation (labeled in UI) |
| **Evaluation Metrics** | Sample-level & Event-level Precision / Recall / F1, FPR, Accuracy, Confusion Matrix, Mean Detection Latency, False Alarm Events | Computed live in browser |

---

## Keyboard Shortcuts & Ergonomics

| Shortcut | Action |
| :--- | :--- |
| `⌘K` / `Ctrl+K` | Open global Command Palette |
| `1` – `8` | Jump between the 8 workspace views |
| `[` | Toggle left navigation sidebar rail |
| `]` | Toggle right contextual inspector |
| `` ` `` | Toggle bottom execution / events / validation console |
| `Esc` | Close Focus Mode modal, popovers, or command palette |

Resizable split handles appear on the expanded sidebar, right inspector, and bottom console edges. All layout preferences, custom imported datasets, pipelines, annotations, experiments, and event triage notes persist automatically in `localStorage`.

---

## Tech Stack

- **Framework:** React 19, TypeScript, Vite 8
- **Styling:** Tailwind CSS v4 (CSS custom-property dual light/dark tokens), Lucide Icons
- **Visualization:** Apache ECharts (ResizeObserver-backed synchronized canvas wrapper)
- **Testing:** Node.js built-in test runner (`node:test`) executed via `tsx`

---

## Project Structure

```text
├── docs/screenshots/              # Captured UI screenshots used in this README
├── src/
│   ├── components/
│   │   ├── EChartWrapper.tsx      # ResizeObserver + synchronized group ECharts wrapper
│   │   ├── layout/                # Sidebar, RightInspector, BottomConsole, CommandPalette, WorkflowStrip
│   │   ├── ui/                    # Button, DisclosurePanel, Popover, BootSplash, ViewSkeleton, ChartFocusModal
│   │   └── views/                 # 8 workspace views (Workbench, Explorer, Pipeline, Anomaly, etc.)
│   ├── lib/
│   │   ├── anomaly.ts             # 8 anomaly detectors + sample/event-level evaluation
│   │   ├── codegen.ts             # Deployment template generators (FastAPI, Docker, OpenAPI)
│   │   ├── datasets.ts            # Synthetic industrial & multivariate telemetry builders
│   │   ├── dsp.ts                 # Interpolation, Butterworth IIR filters, FFT, STFT spectrogram
│   │   ├── multivariate.ts        # Correlation, covariance, rolling coupling, lag cross-corr
│   │   ├── pipeline.ts            # DAG validator, topological executor, auto-layout, presets
│   │   ├── quality.ts             # CSV/JSON parser & data-quality auditing engine
│   │   ├── storage.ts             # localStorage workspace persistence helpers
│   │   └── workbench.test.ts      # Pure-logic unit tests (node:test)
│   ├── types/workbench.ts         # Shared domain types
│   ├── App.tsx                    # Shell layout, shortcuts, resize panes, state orchestration
│   └── index.css                  # Tailwind v4 tokens, dual-theme palette, spring animations
└── index.html
```

---

## Getting Started

### Prerequisites
- Node.js `>= 20`
- npm `>= 9`

### Installation & Development

```bash
# Install dependencies
npm install

# Start the local development server (port 3000)
npm run dev
```

Open `http://localhost:3000` in your browser. Append `?autostart=1` to skip the minimalist boot splash screen.

### Verification Commands

```bash
# Run pure-logic DSP, anomaly, pipeline, and quality unit tests (16 tests)
npx tsx --test src/lib/workbench.test.ts

# Type-check with TypeScript
npm run lint

# Build production bundle
npm run build
```

---

## License

Apache-2.0
