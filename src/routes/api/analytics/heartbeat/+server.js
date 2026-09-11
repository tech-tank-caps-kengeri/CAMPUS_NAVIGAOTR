import { json } from '@sveltejs/kit';
import {
	recordHeartbeat,
	validateDeviceId,
	validateSessionId
} from '$lib/server/analytics.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.analytics.heartbeat');

/** @type {import('./$types').RequestHandler} */
export async function POST({ request }) {
	try {
		const raw = await request.text();
		let body = {};
		try {
			body = raw ? JSON.parse(raw) : {};
		} catch {
			return json({ error: 'Invalid JSON' }, { status: 400 });
		}
		const deviceId = body?.deviceId;
		const sessionId = body?.sessionId;

		if (!validateDeviceId(deviceId) || !validateSessionId(sessionId)) {
			return json({ error: 'Invalid deviceId or sessionId' }, { status: 400 });
		}

		const ok = await recordHeartbeat({
			deviceId,
			sessionId,
			ts: typeof body.ts === 'number' ? body.ts : undefined,
			ending: body.ending === true
		});

		if (!ok) {
			return json({ error: 'Failed to record heartbeat' }, { status: 503 });
		}

		return json({ ok: true });
	} catch (err) {
		log.error('Heartbeat failed', { err });
		return json({ error: 'Failed to record heartbeat' }, { status: 500 });
	}
}
