import { trace, context } from '@opentelemetry/api';
import { logs, SeverityNumber } from '@opentelemetry/api-logs';

const LOG_LEVELS = {
	debug: 10,
	info: 20,
	warn: 30,
	error: 40
};

const OTEL_LOG_LEVELS = {
	debug: SeverityNumber.DEBUG,
	info: SeverityNumber.INFO,
	warn: SeverityNumber.WARN,
	error: SeverityNumber.ERROR
};

const SERVICE_NAME = process.env.OTEL_SERVICE_NAME || 'campus-navigator';
const ENVIRONMENT = process.env.NODE_ENV || 'development';
const MIN_LEVEL =
	LOG_LEVELS[
		(process.env.LOG_LEVEL || (ENVIRONMENT === 'production' ? 'info' : 'debug')).toLowerCase()
	] ?? LOG_LEVELS.info;
const PRETTY_LOGS = process.env.LOG_PRETTY === 'true' || ENVIRONMENT !== 'production';
const OTEL_LOGS_ENABLED =
	process.env.OTEL_LOGS_EXPORTER === 'otlp' ||
	(process.env.GITLAB_OBSERVABILITY_ENABLED === 'true' && Boolean(process.env.GITLAB_O11Y_SERVICE_ACCOUNT_KEY));

/** @param {unknown} value */
function serializeError(value) {
	if (!value) return undefined;
	if (value instanceof Error) {
		return {
			name: value.name,
			message: value.message,
			stack: value.stack
		};
	}
	if (typeof value === 'object') return value;
	return { message: String(value) };
}

function getTraceContext() {
	const span = trace.getSpan(context.active());
	if (!span) return {};

	const spanContext = span.spanContext();
	if (!spanContext?.traceId) return {};

	return {
		traceId: spanContext.traceId,
		spanId: spanContext.spanId
	};
}

/** @param {Record<string, unknown>} attributes */
function flattenAttributes(attributes) {
	/** @type {Record<string, string>} */
	const flat = {};
	for (const [key, value] of Object.entries(attributes)) {
		if (value == null) continue;
		if (typeof value === 'object') {
			flat[key] = JSON.stringify(value);
		} else {
			flat[key] = String(value);
		}
	}
	return flat;
}

/** @param {string} level @param {string} message @param {Record<string, unknown>} fields */
function emitOtelLog(level, message, fields = {}) {
	if (!OTEL_LOGS_ENABLED) return;

	const logger = logs.getLogger(SERVICE_NAME);
	logger.emit({
		severityNumber: OTEL_LOG_LEVELS[level] ?? SeverityNumber.INFO,
		severityText: level,
		body: message,
		attributes: flattenAttributes({
			'service.name': SERVICE_NAME,
			'deployment.environment': ENVIRONMENT,
			...fields
		})
	});
}

/** @param {Record<string, unknown>} fields */
function writeLog(level, message, fields = {}) {
	const levelValue = LOG_LEVELS[level];
	if (levelValue < MIN_LEVEL) return;

	const entry = {
		ts: new Date().toISOString(),
		level,
		service: SERVICE_NAME,
		env: ENVIRONMENT,
		msg: message,
		...getTraceContext(),
		...fields
	};

	if (entry.err) {
		entry.err = serializeError(entry.err);
	}

	emitOtelLog(level, message, entry);

	if (PRETTY_LOGS) {
		const prefix = `[${entry.ts}] ${level.toUpperCase()} ${entry.module ? `[${entry.module}] ` : ''}`;
		const details = { ...entry };
		delete details.ts;
		delete details.level;
		delete details.msg;
		delete details.service;
		delete details.env;
		delete details.module;
		const detailKeys = Object.keys(details);
		if (detailKeys.length === 0) {
			console[level === 'debug' ? 'log' : level](`${prefix}${message}`);
			return;
		}
		console[level === 'debug' ? 'log' : level](`${prefix}${message}`, details);
		return;
	}

	console.log(JSON.stringify(entry));
}

/** @param {string} moduleName */
export function createLogger(moduleName) {
	return {
		debug: (message, fields) => writeLog('debug', message, { module: moduleName, ...fields }),
		info: (message, fields) => writeLog('info', message, { module: moduleName, ...fields }),
		warn: (message, fields) => writeLog('warn', message, { module: moduleName, ...fields }),
		error: (message, fields) => writeLog('error', message, { module: moduleName, ...fields }),
		child: (fields) => ({
			debug: (message, extra) =>
				writeLog('debug', message, { module: moduleName, ...fields, ...extra }),
			info: (message, extra) =>
				writeLog('info', message, { module: moduleName, ...fields, ...extra }),
			warn: (message, extra) =>
				writeLog('warn', message, { module: moduleName, ...fields, ...extra }),
			error: (message, extra) =>
				writeLog('error', message, { module: moduleName, ...fields, ...extra })
		})
	};
}

export const logger = createLogger('app');
