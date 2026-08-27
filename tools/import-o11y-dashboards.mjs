import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { applyO11yExporterEnv, getO11yAuthHeader, getO11yUiLinks } from '../config/gitlab-o11y.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dashboardsDir = path.join(root, 'config', 'o11y', 'dashboards');

function parseAuthHeader(headerValue) {
	if (!headerValue) return {};
	const idx = headerValue.indexOf('=');
	if (idx === -1) return {};
	return { [headerValue.slice(0, idx).trim()]: headerValue.slice(idx + 1).trim() };
}

async function o11yRequest(baseUrl, headerValue, endpoint, options = {}) {
	const response = await fetch(`${baseUrl}${endpoint}`, {
		...options,
		headers: {
			...parseAuthHeader(headerValue),
			'Content-Type': 'application/json',
			...(options.headers || {})
		}
	});

	if (!response.ok) {
		const body = await response.text();
		throw new Error(`${response.status} ${endpoint}: ${body.slice(0, 400)}`);
	}

	if (response.status === 204) return null;
	return response.json();
}

function loadDashboardDefinitions() {
	const apmSource = path.join(dashboardsDir, 'signoz-apm-template-source.json');
	if (!fs.existsSync(apmSource)) {
		throw new Error(`Missing dashboard template: ${apmSource}`);
	}

	const apm = JSON.parse(fs.readFileSync(apmSource, 'utf8'));
	apm.spec.display.name = 'Campus Navigator APM';
	apm.spec.display.description =
		'Latency, throughput, error rate, DB metrics, and external calls for campus-navigator.';
	apm.tags = [
		...(apm.tags || []),
		{ key: 'tag', value: 'campus-navigator' },
		{ key: 'service', value: 'campus-navigator' }
	];

	return [
		{
			file: 'campus-navigator-apm.json',
			body: apm
		}
	];
}

async function listDashboards(baseUrl, headerValue) {
	const result = await o11yRequest(baseUrl, headerValue, '/api/v2/dashboards?limit=100');
	return result?.data || result?.dashboards || result || [];
}

async function importDashboard(baseUrl, headerValue, dashboard) {
	const existing = await listDashboards(baseUrl, headerValue);
	const title = dashboard.body?.spec?.display?.name || dashboard.body?.title;
	const alreadyExists = existing.some((item) => {
		const name = item?.spec?.display?.name || item?.title || item?.name;
		return name === title;
	});

	if (alreadyExists) {
		console.log(`  skip ${title} (already exists)`);
		return 'skipped';
	}

	await o11yRequest(baseUrl, headerValue, '/api/v2/dashboards', {
		method: 'POST',
		body: JSON.stringify(dashboard.body)
	});
	console.log(`  imported ${title}`);
	return 'imported';
}

async function verifySignal(baseUrl, headerValue, endpoint) {
	const response = await fetch(`${baseUrl}${endpoint}`, {
		method: 'POST',
		headers: {
			...parseAuthHeader(headerValue),
			'Content-Type': 'application/x-protobuf'
		},
		body: new Uint8Array([0])
	});
	return response.status;
}

async function main() {
	applyO11yExporterEnv();
	const headerValue = getO11yAuthHeader();
	const o11yBase = (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || '').replace(/\/$/, '');

	if (!headerValue) {
		throw new Error('Set GITLAB_O11Y_SERVICE_ACCOUNT_KEY before importing dashboards');
	}
	if (!o11yBase) throw new Error('Missing OTEL_EXPORTER_OTLP_ENDPOINT');

	console.log('[o11y] Verifying telemetry endpoints...');
	for (const [name, endpoint] of [
		['traces', '/v1/traces'],
		['metrics', '/v1/metrics'],
		['logs', '/v1/logs']
	]) {
		const status = await verifySignal(o11yBase, headerValue, endpoint);
		console.log(`  ${name}: HTTP ${status}`);
	}

	console.log('[o11y] Importing dashboards...');
	const dashboards = loadDashboardDefinitions();
	for (const dashboard of dashboards) {
		const outPath = path.join(dashboardsDir, dashboard.file);
		fs.writeFileSync(outPath, JSON.stringify(dashboard.body, null, 2));
		await importDashboard(o11yBase, headerValue, dashboard);
	}

	const links = getO11yUiLinks();
	console.log('\n[o11y] Open in GitLab Observability:');
	console.log(`  Services:    ${links.services}`);
	console.log(`  Dashboards:  ${links.dashboards}`);
	console.log(`  Traces:      ${links.traces}`);
	console.log(`  Metrics:     ${links.metrics}`);
	console.log(`  Logs:        ${links.logs}`);
	console.log(`  Alerts:      ${links.alerts}`);
}

main().catch((error) => {
	console.error('[o11y] Dashboard import failed:', error.message);
	process.exit(1);
});
