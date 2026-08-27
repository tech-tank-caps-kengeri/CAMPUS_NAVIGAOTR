import { metrics } from '@opentelemetry/api';

const meter = metrics.getMeter('campus-navigator');

const httpRequestDuration = meter.createHistogram('campus.http.server.duration', {
	description: 'HTTP request duration in milliseconds',
	unit: 'ms'
});

const httpRequestTotal = meter.createCounter('campus.http.server.requests', {
	description: 'Total HTTP requests handled by the app'
});

const httpRequestErrors = meter.createCounter('campus.http.server.errors', {
	description: 'Total HTTP 5xx responses'
});

const bootstrapEvents = meter.createCounter('campus.bootstrap.events', {
	description: 'Application bootstrap lifecycle events'
});

const dbOperationDuration = meter.createHistogram('campus.db.operation.duration', {
	description: 'Database operation duration in milliseconds',
	unit: 'ms'
});

/** @param {{ method: string, route: string, status: number, durationMs: number }} input */
export function recordHttpRequest(input) {
	const attributes = {
		'http.request.method': input.method,
		'http.route': input.route,
		'http.response.status_code': String(input.status)
	};

	httpRequestTotal.add(1, attributes);
	httpRequestDuration.record(input.durationMs, attributes);

	if (input.status >= 500) {
		httpRequestErrors.add(1, attributes);
	}
}

/** @param {'started' | 'completed' | 'failed'} event */
export function recordBootstrapEvent(event) {
	bootstrapEvents.add(1, { event });
}

/** @param {string} operation @param {number} durationMs @param {{ ok?: boolean }} [meta] */
export function recordDbOperation(operation, durationMs, meta = {}) {
	dbOperationDuration.record(durationMs, {
		'db.operation': operation,
		'db.success': String(meta.ok !== false)
	});
}
