import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs';
import { logs } from '@opentelemetry/api-logs';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
	ATTR_SERVICE_NAME,
	ATTR_SERVICE_VERSION,
	SEMRESATTRS_DEPLOYMENT_ENVIRONMENT
} from '@opentelemetry/semantic-conventions';
import { applyO11yExporterEnv, isO11yExportConfigured } from './config/gitlab-o11y.mjs';

const requested =
	process.env.OTEL_ENABLED === 'true' || process.env.GITLAB_OBSERVABILITY_ENABLED === 'true';
const o11y = applyO11yExporterEnv();
const enabled = requested && isO11yExportConfigured();

if (!requested) {
	console.log('[observability] OpenTelemetry disabled (set OTEL_ENABLED=true to enable)');
} else if (!o11y.tracesEndpoint) {
	console.warn(
		'[observability] OpenTelemetry requested but no OTLP endpoint configured; set GITLAB_NAMESPACE_ID or OTEL_EXPORTER_OTLP_ENDPOINT'
	);
} else if (!o11y.hasAuth) {
	console.warn(
		'[observability] OpenTelemetry endpoint configured but missing auth; set GITLAB_O11Y_SERVICE_ACCOUNT_KEY from Observe > Service Accounts > prod-server > Keys'
	);
} else {
	const serviceName = process.env.OTEL_SERVICE_NAME || 'campus-navigator';
	const serviceVersion =
		process.env.OTEL_SERVICE_VERSION || process.env.CI_COMMIT_SHORT_SHA || 'dev';
	const environment =
		process.env.CI_ENVIRONMENT_NAME || process.env.NODE_ENV || 'development';
	const gitlabProjectId = process.env.GITLAB_PROJECT_ID || process.env.CI_PROJECT_ID || '';
	const gitlabProjectName =
		process.env.GITLAB_PROJECT_PATH || process.env.CI_PROJECT_NAME || 'campus-navigator';

	const resource = resourceFromAttributes({
		[ATTR_SERVICE_NAME]: serviceName,
		[ATTR_SERVICE_VERSION]: serviceVersion,
		[SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: environment,
		'gitlab.project.id': String(gitlabProjectId),
		'gitlab.project.name': gitlabProjectName
	});

	const traceExporter = new OTLPTraceExporter({
		url: o11y.tracesEndpoint
	});
	const metricReader = new PeriodicExportingMetricReader({
		exporter: new OTLPMetricExporter({ url: o11y.metricsEndpoint }),
		exportIntervalMillis: Number(process.env.OTEL_METRIC_EXPORT_INTERVAL || 30000)
	});
	const logExporter = new OTLPLogExporter({ url: o11y.logsEndpoint });
	const loggerProvider = new LoggerProvider({
		resource,
		processors: [new BatchLogRecordProcessor({ exporter: logExporter })]
	});
	logs.setGlobalLoggerProvider(loggerProvider);

	const sdk = new NodeSDK({
		resource,
		traceExporter,
		metricReader,
		instrumentations: [
			getNodeAutoInstrumentations({
				'@opentelemetry/instrumentation-fs': { enabled: false },
				'@opentelemetry/instrumentation-http': {
					ignoreIncomingRequestHook: (request) => {
						const url = request.url || '';
						return (
							url.startsWith('/_app/') ||
							url.startsWith('/favicon') ||
							url.startsWith('/models/') ||
							url.startsWith('/textures/')
						);
					}
				},
				'@opentelemetry/instrumentation-mongodb': { enabled: true },
				'@opentelemetry/instrumentation-redis-4': { enabled: true },
				'@opentelemetry/instrumentation-runtime-node': { enabled: true }
			})
		]
	});

	sdk.start();

	const shutdown = async () => {
		try {
			await loggerProvider.shutdown();
			await sdk.shutdown();
		} catch (error) {
			console.error('[observability] OpenTelemetry shutdown failed:', error);
		}
	};

	process.once('SIGTERM', shutdown);
	process.once('SIGINT', shutdown);

	console.log('[observability] GitLab Observability enabled', {
		serviceName,
		serviceVersion,
		environment,
		signals: ['traces', 'metrics', 'logs'],
		baseUrl: o11y.baseUrl,
		tracesEndpoint: o11y.tracesEndpoint,
		metricsEndpoint: o11y.metricsEndpoint,
		logsEndpoint: o11y.logsEndpoint,
		auth: 'SIGNOZ-API-KEY'
	});
}
