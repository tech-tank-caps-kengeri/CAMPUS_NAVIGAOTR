# GitLab Observability

Full-stack observability for Campus Navigator: **traces**, **metrics**, **logs**, and **dashboards** via GitLab Observability (SigNoz-backed).

## Quick setup

```powershell
# 1. Create a key: Observe > Service Accounts > prod-server > Keys
$env:GITLAB_O11Y_SERVICE_ACCOUNT_KEY="<paste-key>"
npm run setup:o11y
```

Then add `GITLAB_O11Y_SERVICE_ACCOUNT_KEY` to Infisical / k8s secret `campus-navigator-env` and redeploy.

## What is covered

| Signal | Source | Where to view |
| --- | --- | --- |
| **Traces** | HTTP, MongoDB, Redis auto-instrumentation | [Traces](https://129654430.gitlab-o11y.com/traces) |
| **Metrics** | HTTP/runtime/DB/custom app metrics | [Metrics](https://129654430.gitlab-o11y.com/metrics) |
| **Logs** | Structured JSON logs bridged to OTLP | [Logs](https://129654430.gitlab-o11y.com/logs) |
| **Dashboards** | SigNoz APM template imported for `campus-navigator` | [Dashboards](https://129654430.gitlab-o11y.com/dashboards) |
| **Services** | Service map, latency, errors | [Observe → Services](https://gitlab.com/groups/techtank.capskengeri-group/-/observe/services) |
| **Alerts** | Configure in Observe UI | [Alerts](https://129654430.gitlab-o11y.com/alerts) |

## Service account (recommended)

| Item | Value |
| --- | --- |
| Account | `prod-server` |
| ID | `01a04498-6519-76e0-b2b5-588b75037794` |
| Keys | [Create key](https://gitlab.com/groups/techtank.capskengeri-group/-/observe/service_accounts/01a04498-6519-76e0-b2b5-588b75037794/keys) |

Auth header used by the app:

```env
GITLAB_O11Y_SERVICE_ACCOUNT_KEY=<key-from-keys-tab>
# auto-mapped to:
# OTEL_EXPORTER_OTLP_HEADERS=SIGNOZ-API-KEY=<key>
```

## Environment variables

```env
OTEL_ENABLED=true
GITLAB_OBSERVABILITY_ENABLED=true
GITLAB_NAMESPACE_ID=129654430
GITLAB_PROJECT_ID=85695398
GITLAB_PROJECT_PATH=techtank.capskengeri-group/Campus-Navigator-campus
GITLAB_O11Y_SERVICE_ACCOUNT_KEY=<prod-server-key>
OTEL_SERVICE_NAME=campus-navigator
OTEL_EXPORTER_OTLP_ENDPOINT=https://129654430.gitlab-o11y.com
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=https://129654430.gitlab-o11y.com/v1/traces
OTEL_EXPORTER_OTLP_METRICS_ENDPOINT=https://129654430.gitlab-o11y.com/v1/metrics
OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=https://129654430.gitlab-o11y.com/v1/logs
OTEL_TRACES_EXPORTER=otlp
OTEL_METRICS_EXPORTER=otlp
OTEL_LOGS_EXPORTER=otlp
OTEL_METRIC_EXPORT_INTERVAL=30000
LOG_LEVEL=info
```

## NPM scripts

| Script | Purpose |
| --- | --- |
| `npm run setup:gitlab-o11y` | Sync GitLab CI vars + local `.env` metadata |
| `npm run import:o11y-dashboards` | Import APM dashboard into GitLab Observability |
| `npm run setup:o11y` | Run both setup steps |

## Instrumentation details

### Traces
- Incoming/outgoing HTTP
- MongoDB queries
- Redis commands
- Static assets excluded (`/_app/*`, `/models/*`, favicon)

### Metrics
Auto-collected:
- Node.js runtime (memory, event loop, GC)
- HTTP server metrics from OpenTelemetry auto-instrumentation

Custom app metrics (`src/lib/server/metrics.js`):
- `campus.http.server.requests`
- `campus.http.server.duration`
- `campus.http.server.errors`
- `campus.bootstrap.events`
- `campus.db.operation.duration`

### Logs
Structured JSON logs from `src/lib/server/logger.js` are:
- Written to stdout for container/k8s collection
- Exported to GitLab Observability via OTLP when enabled
- Correlated with traces via `traceId` / `spanId`

### Dashboards
Imported dashboard: **Campus Navigator APM**
- P50/P90/P99 latency
- Request rate and error percentage
- DB and external call panels
- Filter by `service.name = campus-navigator`

Source template: SigNoz APM dashboard (`config/o11y/dashboards/signoz-apm-template-source.json`)

Re-import anytime:

```bash
npm run import:o11y-dashboards
```

## Verify after deploy

1. Open [Observe → Services](https://gitlab.com/groups/techtank.capskengeri-group/-/observe/services) → select `campus-navigator`
2. Open [Dashboards](https://129654430.gitlab-o11y.com/dashboards) → **Campus Navigator APM**
3. Open [Logs](https://129654430.gitlab-o11y.com/logs) → filter `service.name = campus-navigator`
4. Open [Traces](https://129654430.gitlab-o11y.com/traces) → filter by service

## Project metadata

| Item | Value |
| --- | --- |
| GitLab project | [Campus-Navigator-campus](https://gitlab.com/techtank.capskengeri-group/Campus-Navigator-campus) |
| Project ID | `85695398` |
| Group ID | `129654430` |
| O11y instance | `https://129654430.gitlab-o11y.com` |
