/** @param {NodeJS.ProcessEnv} env */
export function getO11yBaseUrl(env = process.env) {
	if (env.OTEL_EXPORTER_OTLP_ENDPOINT) {
		return env.OTEL_EXPORTER_OTLP_ENDPOINT.replace(/\/$/, '');
	}

	const namespaceId = env.GITLAB_NAMESPACE_ID;
	if (namespaceId) {
		return `https://${namespaceId}.gitlab-o11y.com`;
	}

	return null;
}

/** @param {NodeJS.ProcessEnv} env */
export function getO11yAuthHeader(env = process.env) {
	return (
		env.OTEL_EXPORTER_OTLP_HEADERS ||
		env.OTEL_EXPORTER_OTLP_TRACES_HEADERS ||
		(env.GITLAB_O11Y_SERVICE_ACCOUNT_KEY
			? `SIGNOZ-API-KEY=${env.GITLAB_O11Y_SERVICE_ACCOUNT_KEY}`
			: '')
	);
}

/** @param {NodeJS.ProcessEnv} env */
export function applyO11yExporterEnv(env = process.env) {
	const baseUrl = getO11yBaseUrl(env);
	if (baseUrl && !env.OTEL_EXPORTER_OTLP_ENDPOINT) {
		process.env.OTEL_EXPORTER_OTLP_ENDPOINT = baseUrl;
	}

	if (baseUrl && !env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) {
		process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT = `${baseUrl}/v1/traces`;
	}

	if (baseUrl && !env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT) {
		process.env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT = `${baseUrl}/v1/metrics`;
	}

	if (baseUrl && !env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) {
		process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT = `${baseUrl}/v1/logs`;
	}

	const headerValue = getO11yAuthHeader(env);
	if (headerValue) {
		for (const key of [
			'OTEL_EXPORTER_OTLP_HEADERS',
			'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
			'OTEL_EXPORTER_OTLP_METRICS_HEADERS',
			'OTEL_EXPORTER_OTLP_LOGS_HEADERS'
		]) {
			if (!process.env[key]) process.env[key] = headerValue;
		}
	}

	if (!process.env.OTEL_METRIC_EXPORT_INTERVAL) {
		process.env.OTEL_METRIC_EXPORT_INTERVAL = '30000';
	}

	if (!process.env.OTEL_LOGS_EXPORTER && headerValue && baseUrl) {
		process.env.OTEL_LOGS_EXPORTER = 'otlp';
	}

	if (!process.env.OTEL_METRICS_EXPORTER && headerValue && baseUrl) {
		process.env.OTEL_METRICS_EXPORTER = 'otlp';
	}

	if (!process.env.OTEL_TRACES_EXPORTER && headerValue && baseUrl) {
		process.env.OTEL_TRACES_EXPORTER = 'otlp';
	}

	return {
		baseUrl,
		tracesEndpoint: process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || null,
		metricsEndpoint: process.env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT || null,
		logsEndpoint: process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT || null,
		hasAuth: Boolean(headerValue)
	};
}

/** @param {NodeJS.ProcessEnv} env */
export function isO11yExportConfigured(env = process.env) {
	const resolved = applyO11yExporterEnv(env);
	return Boolean(resolved.tracesEndpoint && resolved.hasAuth);
}

/** @param {NodeJS.ProcessEnv} env */
export function getO11yUiLinks(env = process.env) {
	const namespaceId = env.GITLAB_NAMESPACE_ID || '129654430';
	const base = `https://gitlab.com/groups/techtank.capskengeri-group/-/observe`;
	const o11yBase = getO11yBaseUrl(env) || `https://${namespaceId}.gitlab-o11y.com`;

	return {
		services: `${base}/services`,
		dashboards: `${o11yBase}/dashboards`,
		traces: `${o11yBase}/traces`,
		metrics: `${o11yBase}/metrics`,
		logs: `${o11yBase}/logs`,
		alerts: `${o11yBase}/alerts`,
		serviceAccounts: `${base}/service_accounts`
	};
}
