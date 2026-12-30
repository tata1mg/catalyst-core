---
title: "OpenTelemetry Tracing for Catalyst"
sidebar_label: "OpenTelemetry Integration"
description: "Add OpenTelemetry tracing to a Catalyst server from preServerInit(), with configuration options, error sampling and local collector verification."
slug: opentelemetry-integration
id: opentelemetry-integration
---

# OpenTelemetry Integration

Catalyst applications can be instrumented with OpenTelemetry from the server startup path. The right place to initialize telemetry is `preServerInit()` in `server/index.js`, because it runs before the Express server begins handling traffic.

---

## Installation

Install the required OpenTelemetry packages for automatic instrumentation and OTLP export (both gRPC and HTTP exporters are imported by `catalyst-core/otel`):

```bash
npm install @opentelemetry/auto-instrumentations-node @opentelemetry/sdk-node @opentelemetry/exporter-trace-otlp-grpc @opentelemetry/exporter-metrics-otlp-grpc @opentelemetry/exporter-trace-otlp-http @opentelemetry/exporter-metrics-otlp-http
```

## Quick Setup

Import the OpenTelemetry SDK from catalyst-core:

```javascript
import Otel from "catalyst-core/otel";
```

Tracing is opt-in. Set `"OTEL_ENABLE": true` in `config/config.json`; without it `Otel.init()` does nothing.

Initialize OpenTelemetry in your named `preServerInit()` export in `server/index.js`:

```javascript
export const preServerInit = () => {
    Otel.init();
};
```

This gives you a minimal integration with automatic instrumentation and default export settings.

`Otel.init()` logs through the app's global `logger` when one is set (see [Logging](./08-Logging.md)). Without one, it logs to `console`, so calling `configureLogger()` first is optional.

## Why `preServerInit()` Matters

`preServerInit()` runs before the server starts accepting requests. That makes it the correct place for:

- telemetry bootstrap
- logger setup
- shared service initialization
- startup-only configuration

Initializing telemetry later in the request lifecycle risks missing early startup spans and server-level failures.

## Configuration

You can customize the OpenTelemetry setup by passing a configuration object to `Otel.init()`:

```javascript
export const preServerInit = () => {
    Otel.init({
        serviceName: "my-service",
        serviceVersion: "1.0.0",
        environment: "production",
        traceProtocol: "http",
        traceUrl: "http://localhost:4318/v1/traces",
        metricProtocol: "http",
        metricUrl: "http://localhost:4318/v1/metrics",
        traceHeaders: {
            "Authorization": "Bearer your-token"
        },
        metricHeaders: {
            "Authorization": "Bearer your-token"
        },
        exportIntervalMillis: 5000
    });
};
```

### Configuration Options

| Option | Type | Description | Default |
|--------|------|-------------|---------|
| `serviceName` | string | Name of your service | `"catalyst-server"` |
| `serviceVersion` | string | Version of your service | `"1.0.0"` |
| `environment` | string | Environment (dev, staging, prod) | `"development"` |
| `traceProtocol` | string | `"grpc"` or `"http"` | `"grpc"` |
| `traceUrl` | string | OTLP trace export endpoint | `"http://localhost:4317"` |
| `metricProtocol` | string | `"grpc"` or `"http"`. Metrics stay off when omitted | none |
| `metricUrl` | string | OTLP metric export endpoint | `"http://localhost:4317"` |
| `traceHeaders` | object | Headers for trace export | `{}` |
| `metricHeaders` | object | Headers for metric export | `{}` |
| `exportIntervalMillis` | number | Metric export interval in ms | `10000` |
| `batchProcessorConfig` | object | Passed to the trace `BatchSpanProcessor` (for example `maxQueueSize`, `scheduledDelayMillis`) | `{}` |
| `samplingRate` | number | Head-sampling rate in `[0, 1]` for normal traffic | `1.0` |
| `errorSampling` | object | Status-aware error sampling, described below | off |
| `enableMemoryDiagnostics` | boolean | Periodic memory heartbeat and high-memory warnings. Needs `errorSampling.ENABLED` | `true` |
| `diagnosticsIntervalMillis` | number | Memory heartbeat interval in ms | `60000` |
| `highMemoryRssMB` | number | Optional RSS threshold in MB that triggers high-memory warning logs | auto |
| `highMemoryHeapUsedMB` | number | Optional heap-used threshold in MB that triggers high-memory warning logs | auto |
| `instrumentations` | array | Optional custom OpenTelemetry instrumentation list overriding defaults | auto-instrumentations |
| `grpcCredentials` | object | Optional gRPC channel credentials for TLS/mTLS OTLP export | insecure |

### Status-Aware Error Sampling

Head sampling decides whether to keep a trace when the request starts, before anyone knows it will fail. With a low `samplingRate`, most error traces are dropped along with everything else. Setting `errorSampling.ENABLED` buffers unsampled traces in memory and re-evaluates each one when its request ends. Traces that ended in an error get a second, independent chance to be exported, on top of the normal sampling rate.

```javascript
Otel.init({
    samplingRate: 0.05,
    errorSampling: {
        ENABLED: true,
        RATE_5XX: 1.0, // promote 5xx roots and roots with an OTel ERROR status
        RATE_4XX: 0.2, // promote a share of 4xx roots
        EXPORT_FULL_TRACE_ON_ERROR: false, // on promotion, export every buffered span, not just the root and error spans
        PROMOTE_HANDLED_ERRORS: false, // also promote 2xx roots whose child spans errored
        REPORT_ACTUAL_PROMOTION_RATE: false, // when true, put the promotion rate, not samplingRate, in the exported sample_rate
        SKIP_PROMOTION_CODES: [408, 504, 524, 598, 599], // never promoted
        PROMOTE_BOT_TRAFFIC: false, // bot traffic (http.response.is_bot) is not promoted
    },
})
```

Every `errorSampling` key is optional. The values above are the defaults, except `RATE_4XX`, which defaults to `samplingRate`.

While error sampling is on, the server also logs a memory heartbeat every `diagnosticsIntervalMillis` with RSS, heap, and trace buffer size, and warns when memory gets close to the container limit. Process CPU and memory metrics are exported alongside request spans when `metricProtocol` is configured.

## Tracing Helpers & Response Flush Middleware

In addition to `Otel.init()`, `catalyst-core/otel` exports helper instrumentation APIs (`packages/catalyst-core/src/otel.js`):

- `withObservability(serviceName, fn, spanName?)`: wraps a sync or async function in an active OpenTelemetry span, records exceptions, and returns an async wrapper function.
- `withSyncObservability(serviceName, fn, spanName?)`: wraps a **synchronous** function in an active span while preserving synchronous return values and call-site behavior.
- `responseFlushMiddleware(serviceName, flushName?, compressName?)`: Express middleware that records `response.compress` (gzip/brotli) and `response.flush` (socket egress) sibling spans. Catalyst mounts `responseFlushMiddleware` automatically right before `compression()` inside `expressServer.ts` when `OTEL_ENABLE` is `true`.

```javascript
import { withObservability, withSyncObservability } from "catalyst-core/otel";

const loadCatalog = withObservability("my-service", async (id) => {
  return fetchCatalog(id);
}, "catalog.load");

const parsePayload = withSyncObservability("my-service", (raw) => {
  return JSON.parse(raw);
}, "catalog.parse");
```

## Production Guidance

- Set a stable `serviceName`, `serviceVersion`, and `environment`.
- Point `traceUrl` and `metricUrl` at a real OTLP collector or managed endpoint.
- Use export headers only for credentials or tenant routing, not as a substitute for proper endpoint configuration.
- Keep startup instrumentation in the server layer rather than scattering it across app modules.

## Manual Setup

For more control over the OpenTelemetry configuration, you can set it up manually using the Node SDK:

```javascript
import { NodeSDK } from '@opentelemetry/sdk-node';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';

export const preServerInit = () => {
    const sdk = new NodeSDK({
        resource: resourceFromAttributes({
            [ATTR_SERVICE_NAME]: 'catalyst-app',
        }),
        spanProcessor: new SimpleSpanProcessor(new OTLPTraceExporter()),
    });
    
    sdk.start();
};
```

## Local Verification

You need an OpenTelemetry collector with a compatible backend to test OpenTelemetry traces locally.

### Setting Up a Local OpenTelemetry Collector

The OpenTelemetry Collector acts as a middleman between your application and observability backends. It receives, processes, and exports telemetry data. Here are several options for local testing:

#### Option 1: Docker Compose with Jaeger and Prometheus

Create a `docker-compose.yml` file for a complete observability stack:

```yaml
version: '3.8'
services:
  # Jaeger
  jaeger:
    image: jaegertracing/all-in-one:latest
    ports:
      - "16686:16686"
      - "14268:14268"
    environment:
      - COLLECTOR_OTLP_ENABLED=true

  # OpenTelemetry Collector
  otel-collector:
    image: otel/opentelemetry-collector-contrib:latest
    command: ["--config=/etc/otel-collector-config.yaml"]
    volumes:
      - ./otel-collector-config.yaml:/etc/otel-collector-config.yaml
    ports:
      - "4317:4317"   # OTLP gRPC receiver
      - "4318:4318"   # OTLP HTTP receiver
    depends_on:
      - jaeger

    # Prometheus
  prometheus:
    image: prom/prometheus:latest
    volumes:
      - ./prometheus.yaml:/etc/prometheus/prometheus.yml
    ports:
      - "9090:9090"
```

Create an `otel-collector-config.yaml` file:

```yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317
      http:
        endpoint: 0.0.0.0:4318

processors:
  batch:

exporters:
  otlp/jaeger:
    endpoint: jaeger:4317
    tls:
      insecure: true
  prometheus:
    endpoint: "0.0.0.0:8889"

service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [batch]
      exporters: [otlp/jaeger]
    metrics:
      receivers: [otlp]
      processors: [batch]
      exporters: [prometheus]
```

Create a `prometheus.yaml` file

```yaml
scrape_configs:
  - job_name: 'otel-collector'
    static_configs:
      - targets: ['otel-collector:8889']
    scrape_interval: 10s
    metrics_path: /metrics
```

Start the stack: `docker-compose up -d`

Access Jaeger UI at: http://localhost:16686
Access Prometheus UI at: http://localhost:9090

You can also set up a custom Grafana instance linking to Prometheus for advanced dashboards and alerting
For more details see: [Grafana](https://grafana.com/docs/grafana/latest/getting-started/get-started-grafana-prometheus/#configure-prometheus-for-grafana)

#### Option 2: Console Exporter

For quick debugging without external dependencies, use the console exporter:

```javascript
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ConsoleSpanExporter } from '@opentelemetry/sdk-trace-node';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

export const preServerInit = () => {
    const sdk = new NodeSDK({
        resource: resourceFromAttributes({
            [ATTR_SERVICE_NAME]: 'catalyst-app-debug',
        }),
        traceExporter: new ConsoleSpanExporter(),
    });
    
    sdk.start();
};
```

## Compatible Backends

Popular observability backends that work with OpenTelemetry:

- **Jaeger**: Open-source distributed tracing platform
- **Zipkin**: Distributed tracing system
- **Grafana Cloud**: Managed observability platform
- **New Relic**: Full-stack observability
- **Datadog**: Cloud monitoring platform
- **Honeycomb**: Observability for complex systems
- **Lightstep**: Distributed tracing and performance monitoring

## Verifying Your Setup

1. Start your observability backend
2. Run your Catalyst application with OpenTelemetry enabled
3. Make some requests to your application
4. Check your backend's UI for traces and metrics

For Jaeger, visit http://localhost:16686 and select your service from the dropdown to view traces.
