import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const configPath = path.join(root, 'config', 'gitlab.json');
const envPath = path.join(root, '.env');
const opencodeConfigPath = path.join(
	process.env.USERPROFILE || process.env.HOME || '',
	'.config',
	'opencode',
	'opencode.jsonc'
);

function readGitlabTokenFromOpencode(filePath) {
	const raw = fs.readFileSync(filePath, 'utf8');
	const match = raw.match(/"GITLAB_TOKEN"\s*:\s*"([^"]+)"/);
	if (!match) throw new Error('GITLAB_TOKEN not found in opencode config');
	return match[1];
}

function loadToken() {
	if (process.env.GITLAB_TOKEN) return process.env.GITLAB_TOKEN;
	if (fs.existsSync(opencodeConfigPath)) return readGitlabTokenFromOpencode(opencodeConfigPath);
	throw new Error(
		'Set GITLAB_TOKEN or configure gitlab MCP token in ~/.config/opencode/opencode.jsonc'
	);
}

function parseEnv(content) {
	const lines = content.split(/\r?\n/);
	const map = new Map();
	for (const line of lines) {
		if (!line || line.startsWith('#') || !line.includes('=')) continue;
		const idx = line.indexOf('=');
		map.set(line.slice(0, idx), line.slice(idx + 1));
	}
	return map;
}

function serializeEnv(map, originalContent) {
	const preserved = originalContent
		.split(/\r?\n/)
		.filter((line) => {
			if (!line || line.startsWith('#') || !line.includes('=')) return true;
			const key = line.slice(0, line.indexOf('='));
			return !map.has(key);
		})
		.join('\n')
		.trimEnd();

	const appended = [...map.entries()].map(([key, value]) => `${key}=${value}`).join('\n');
	return preserved ? `${preserved}\n\n${appended}\n` : `${appended}\n`;
}

async function gitlabRequest(apiUrl, token, endpoint, options = {}) {
	const response = await fetch(`${apiUrl}/api/v4${endpoint}`, {
		...options,
		headers: {
			'PRIVATE-TOKEN': token,
			'Content-Type': 'application/json',
			...(options.headers || {})
		}
	});

	if (!response.ok) {
		const body = await response.text();
		throw new Error(`${response.status} ${endpoint}: ${body}`);
	}

	if (response.status === 204) return null;
	return response.json();
}

async function upsertProjectVariable(apiUrl, token, projectId, key, value, masked = false) {
	const payload = {
		key,
		value,
		protected: false,
		masked,
		raw: false,
		variable_type: 'env_var',
		environment_scope: '*'
	};

	try {
		await gitlabRequest(apiUrl, token, `/projects/${projectId}/variables/${encodeURIComponent(key)}`, {
			method: 'PUT',
			body: JSON.stringify(payload)
		});
		return 'updated';
	} catch {
		await gitlabRequest(apiUrl, token, `/projects/${projectId}/variables`, {
			method: 'POST',
			body: JSON.stringify(payload)
		});
		return 'created';
	}
}

async function checkO11yHealth(healthUrl) {
	try {
		const response = await fetch(healthUrl, { signal: AbortSignal.timeout(10000) });
		if (!response.ok) return { ok: false, status: response.status };
		const body = await response.json();
		return { ok: body?.status === 'ok', status: response.status, body };
	} catch (error) {
		return { ok: false, error: error.message };
	}
}

async function main() {
	const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
	const token = loadToken();
	const project = config.activeProject;
	const o11y = config.observability;
	const apiUrl = config.apiUrl;

	console.log('[gitlab] Validating token and project...');
	const [remoteProject, variables] = await Promise.all([
		gitlabRequest(apiUrl, token, `/projects/${encodeURIComponent(project.path)}`),
		gitlabRequest(apiUrl, token, `/projects/${project.id}/variables`)
	]);

	console.log('[gitlab] Project:', remoteProject.path_with_namespace);
	console.log('[gitlab] Project ID:', remoteProject.id);
	console.log('[gitlab] Namespace ID:', remoteProject.namespace.id);
	console.log('[gitlab] Registry:', remoteProject.container_registry_image_prefix);

	const health = await checkO11yHealth(o11y.healthEndpoint);
	console.log(
		'[gitlab] Observability health:',
		health.ok ? 'ok' : `unavailable (${health.error || health.status || 'unknown'})`
	);

	const ciVars = {
		GITLAB_PROJECT_ID: String(remoteProject.id),
		GITLAB_NAMESPACE_ID: String(remoteProject.namespace.id),
		GITLAB_PROJECT_PATH: remoteProject.path_with_namespace,
		GITLAB_O11Y_SERVICE_ACCOUNT_NAME: o11y.serviceAccount.name,
		GITLAB_O11Y_SERVICE_ACCOUNT_ID: o11y.serviceAccount.id,
		OTEL_SERVICE_NAME: o11y.serviceName,
		OTEL_EXPORTER_OTLP_ENDPOINT: o11y.o11yBaseUrl,
		OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: o11y.tracesEndpoint,
		OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: o11y.metricsEndpoint,
		OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: o11y.logsEndpoint,
		OTEL_METRIC_EXPORT_INTERVAL: '30000',
		OTEL_LOGS_EXPORTER: 'otlp',
		OTEL_METRICS_EXPORTER: 'otlp',
		OTEL_TRACES_EXPORTER: 'otlp',
		LOG_LEVEL: 'info',
		GITLAB_OBSERVABILITY_ENABLED: 'false',
		OTEL_ENABLED: 'false'
	};

	console.log('[gitlab] Syncing CI/CD variables...');
	for (const [key, value] of Object.entries(ciVars)) {
		const action = await upsertProjectVariable(apiUrl, token, project.id, key, value);
		console.log(`  ${action} ${key}`);
	}

	if (process.env.GITLAB_O11Y_SERVICE_ACCOUNT_KEY) {
		const action = await upsertProjectVariable(
			apiUrl,
			token,
			project.id,
			'GITLAB_O11Y_SERVICE_ACCOUNT_KEY',
			process.env.GITLAB_O11Y_SERVICE_ACCOUNT_KEY,
			true
		);
		console.log(`  ${action} GITLAB_O11Y_SERVICE_ACCOUNT_KEY (masked)`);
		ciVars.GITLAB_OBSERVABILITY_ENABLED = 'true';
		ciVars.OTEL_ENABLED = 'true';
		await upsertProjectVariable(apiUrl, token, project.id, 'OTEL_ENABLED', 'true');
		await upsertProjectVariable(apiUrl, token, project.id, 'GITLAB_OBSERVABILITY_ENABLED', 'true');
	}

	const envMap = parseEnv(fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '');
	envMap.set('GITLAB_API_URL', apiUrl);
	envMap.set('GITLAB_PROJECT_ID', String(remoteProject.id));
	envMap.set('GITLAB_NAMESPACE_ID', String(remoteProject.namespace.id));
	envMap.set('GITLAB_PROJECT_PATH', remoteProject.path_with_namespace);
	envMap.set('GITLAB_O11Y_SERVICE_ACCOUNT_NAME', o11y.serviceAccount.name);
	envMap.set('GITLAB_O11Y_SERVICE_ACCOUNT_ID', o11y.serviceAccount.id);
	envMap.set('OTEL_EXPORTER_OTLP_ENDPOINT', o11y.o11yBaseUrl);
	envMap.set('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', o11y.tracesEndpoint);
	envMap.set('OTEL_EXPORTER_OTLP_METRICS_ENDPOINT', o11y.metricsEndpoint);
	envMap.set('OTEL_EXPORTER_OTLP_LOGS_ENDPOINT', o11y.logsEndpoint);
	envMap.set('OTEL_METRIC_EXPORT_INTERVAL', '30000');
	envMap.set('OTEL_LOGS_EXPORTER', 'otlp');
	envMap.set('OTEL_METRICS_EXPORTER', 'otlp');
	envMap.set('OTEL_TRACES_EXPORTER', 'otlp');
	envMap.set('OTEL_SERVICE_NAME', o11y.serviceName);
	envMap.set('LOG_LEVEL', envMap.get('LOG_LEVEL') || 'info');
	envMap.set('OTEL_ENABLED', process.env.GITLAB_O11Y_SERVICE_ACCOUNT_KEY ? 'true' : 'false');
	envMap.set(
		'GITLAB_OBSERVABILITY_ENABLED',
		process.env.GITLAB_O11Y_SERVICE_ACCOUNT_KEY ? 'true' : 'false'
	);

	if (process.env.GITLAB_O11Y_SERVICE_ACCOUNT_KEY) {
		envMap.set('GITLAB_O11Y_SERVICE_ACCOUNT_KEY', process.env.GITLAB_O11Y_SERVICE_ACCOUNT_KEY);
	}

	fs.writeFileSync(
		envPath,
		serializeEnv(envMap, fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : ''),
		'utf8'
	);
	console.log('[gitlab] Updated .env with GitLab Observability metadata');

	console.log('\n[gitlab] Service account:');
	console.log(`  Name: ${o11y.serviceAccount.name}`);
	console.log(`  ID: ${o11y.serviceAccount.id}`);
	console.log(`  Email: ${o11y.serviceAccount.email}`);
	console.log(`  Keys: ${o11y.serviceAccount.keysUrl}`);

	console.log('\n[gitlab] OTLP endpoints:');
	console.log(`  Base: ${o11y.o11yBaseUrl}`);
	console.log(`  Traces: ${o11y.tracesEndpoint}`);
	console.log(`  Metrics: ${o11y.metricsEndpoint}`);
	console.log(`  Logs: ${o11y.logsEndpoint}`);

	console.log('\n[gitlab] Observe UI:');
	console.log(`  Services:   ${o11y.ui.services}`);
	console.log(`  Dashboards: ${o11y.ui.dashboards}`);
	console.log(`  Traces:     ${o11y.ui.traces}`);
	console.log(`  Metrics:    ${o11y.ui.metrics}`);
	console.log(`  Logs:       ${o11y.ui.logs}`);
	console.log(`  Alerts:     ${o11y.ui.alerts}`);

	console.log('\n[gitlab] Next step (one-time):');
	console.log(`  1. Open ${o11y.serviceAccount.keysUrl}`);
	console.log('  2. Create a key for prod-server and copy it once');
	console.log('  3. Run:');
	console.log('       $env:GITLAB_O11Y_SERVICE_ACCOUNT_KEY="<key>"');
	console.log('       npm run setup:gitlab-o11y');
	console.log('       npm run import:o11y-dashboards');
	console.log('  4. Add the same key to Infisical / k8s secret campus-navigator-env');
	console.log('  5. Redeploy and open Observe > Services / Dashboards / Logs');
}

main().catch((error) => {
	console.error('[gitlab] Setup failed:', error.message);
	process.exit(1);
});
