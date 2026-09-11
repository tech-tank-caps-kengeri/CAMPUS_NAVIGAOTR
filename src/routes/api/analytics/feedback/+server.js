import { json } from '@sveltejs/kit';
import {
	submitFeedback,
	listFeedback,
	validateDeviceId
} from '$lib/server/analytics.js';
import { hasRole } from '$lib/server/auth.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.analytics.feedback');

/** @type {import('./$types').RequestHandler} */
export async function POST({ request }) {
	try {
		const body = await request.json();
		const deviceId = body?.deviceId;

		if (!validateDeviceId(deviceId)) {
			return json({ error: 'Invalid deviceId' }, { status: 400 });
		}

		const doc = await submitFeedback({
			deviceId,
			rating: body.rating,
			comment: body.comment
		});

		if (!doc) {
			return json({ error: 'Invalid feedback' }, { status: 400 });
		}

		return json(doc, { status: 201 });
	} catch (err) {
		log.error('Feedback submit failed', { err });
		return json({ error: 'Failed to submit feedback' }, { status: 500 });
	}
}

/** @type {import('./$types').RequestHandler} */
export async function GET({ cookies }) {
	try {
		const allowed = await hasRole(cookies, ['admin', 'superadmin']);
		if (!allowed) {
			return json({ error: 'Forbidden' }, { status: 403 });
		}
		const items = await listFeedback(100);
		return json(items);
	} catch (err) {
		log.error('Feedback list failed', { err });
		return json([], { status: 200 });
	}
}
