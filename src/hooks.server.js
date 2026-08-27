import crypto from 'crypto';
import { initializeAdmin, seedEventsIfEmpty } from '$lib/server/db.js';
import { createLogger } from '$lib/server/logger.js';
import { recordBootstrapEvent, recordHttpRequest } from '$lib/server/metrics.js';

const log = createLogger('bootstrap');
const httpLog = createLogger('http');

let bootstrapped = false;

/** @param {string} pathname */
function shouldLogRequest(pathname) {
	return !(
		pathname.startsWith('/_app/') ||
		pathname.startsWith('/favicon') ||
		pathname.startsWith('/models/') ||
		pathname.startsWith('/textures/')
	);
}

/** @type {import('@sveltejs/kit').Handle} */
export async function handle({ event, resolve }) {
	if (!bootstrapped) {
		bootstrapped = true;
		log.info('Starting application bootstrap');
		recordBootstrapEvent('started');
		void initializeAdmin()
			.then(() => seedEventsIfEmpty())
			.then(() => {
				recordBootstrapEvent('completed');
				log.info('Application bootstrap completed');
			})
			.catch((err) => {
				recordBootstrapEvent('failed');
				log.error('Application bootstrap failed', { err });
			});
	}

	const requestId = crypto.randomUUID();
	const startedAt = Date.now();
	event.locals.requestId = requestId;

	const pathname = event.url.pathname;
	const requestLogger = httpLog.child({
		requestId,
		method: event.request.method,
		path: pathname
	});

	if (shouldLogRequest(pathname)) {
		requestLogger.debug('Request started');
	}

	try {
		const response = await resolve(event);
		response.headers.set('x-request-id', requestId);

		if (shouldLogRequest(pathname)) {
			const durationMs = Date.now() - startedAt;
			const fields = { status: response.status, durationMs };
			recordHttpRequest({
				method: event.request.method,
				route: pathname,
				status: response.status,
				durationMs
			});

			if (response.status >= 500) {
				requestLogger.error('Request completed', fields);
			} else if (response.status >= 400) {
				requestLogger.warn('Request completed', fields);
			} else {
				requestLogger.info('Request completed', fields);
			}
		}

		return response;
	} catch (error) {
		requestLogger.error('Request failed', {
			durationMs: Date.now() - startedAt,
			err: error
		});
		throw error;
	}
}

/** @type {import('@sveltejs/kit').HandleServerError} */
export function handleError({ error, event }) {
	const requestId = event.locals.requestId || 'unknown';
	httpLog.error('Unhandled server error', {
		requestId,
		method: event.request.method,
		path: event.url.pathname,
		err: error
	});

	return {
		message: process.env.NODE_ENV === 'production' ? 'Internal server error' : 'Internal server error'
	};
}
