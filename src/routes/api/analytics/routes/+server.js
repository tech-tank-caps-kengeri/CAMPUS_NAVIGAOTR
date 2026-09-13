import { json } from '@sveltejs/kit';
import { recordRouteTrip, validateDeviceId, validateSessionId } from '$lib/server/analytics.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.analytics.routes');

/** @type {import('./$types').RequestHandler} */
export async function POST({ request }) {
	try {
		const body = await request.json();
		const deviceId = String(body.deviceId || '');
		const sessionId = String(body.sessionId || '');
		if (!validateDeviceId(deviceId)) {
			return json({ error: 'Invalid deviceId' }, { status: 400 });
		}
		if (sessionId && !validateSessionId(sessionId)) {
			return json({ error: 'Invalid sessionId' }, { status: 400 });
		}

		const saved = await recordRouteTrip({
			tripId: body.tripId,
			deviceId,
			sessionId,
			event: body.event,
			destinationName: body.destinationName,
			start: body.start,
			end: body.end,
			routeSource: body.routeSource,
			altCount: body.altCount,
			selectedAltIndex: body.selectedAltIndex,
			routeLabel: body.routeLabel,
			meters: body.meters,
			etaMinutes: body.etaMinutes,
			classesUsed: body.classesUsed
		});

		if (!saved) {
			return json({ error: 'Could not record trip' }, { status: 400 });
		}
		return json({ ok: true, trip: saved });
	} catch (err) {
		log.error('Route trip POST failed', { err });
		return json({ error: 'Failed' }, { status: 500 });
	}
}
