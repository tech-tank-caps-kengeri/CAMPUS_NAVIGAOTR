import { json } from '@sveltejs/kit';
import { getEvents, createEvent, validateEvent } from '$lib/server/db.js';
import { canCreateEvents, getAuthenticatedUser } from '$lib/server/auth.js';
import { isFullAccessRole } from '$lib/server/permissions.js';
import { grantEventContactAccess } from '$lib/server/event-access.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.events');

function sanitizeEventWrite(eventData) {
	const { notifyContacts: _n, id: _id, createdAt: _c, ...rest } = eventData || {};
	return rest;
}

/** @type {import('./$types').RequestHandler} */
export async function GET({ cookies }) {
	const user = await getAuthenticatedUser(cookies);
	let events = await getEvents();

	if (user?.role === 'event_contact') {
		const ids = user.permissions?.eventIds || [];
		events = events.filter((e) => ids.includes(e.id));
	} else if (!user || (!isFullAccessRole(user.role) && user.role !== 'editor' && user.role !== 'viewer')) {
		events = events.filter((e) => !e.hidden);
	}
	// admin / editor / viewer: see all including hidden

	return json(events, {
		headers: {
			'Cache-Control': user
				? 'private, no-store'
				: 'public, max-age=30, s-maxage=120, stale-while-revalidate=300'
		}
	});
}

/** @type {import('./$types').RequestHandler} */
export async function POST({ request, cookies, url }) {
	if (!(await canCreateEvents(cookies))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	try {
		const body = await request.json();
		const notifyContacts = body.notifyContacts === true;
		const eventData = sanitizeEventWrite(body);

		const errors = validateEvent(eventData);
		if (errors.length > 0) {
			return json({ error: 'Validation failed', errors }, { status: 400 });
		}

		const newEvent = await createEvent(eventData);
		if (!newEvent) {
			return json({ error: 'Failed to create event' }, { status: 500 });
		}

		let invite = null;
		if (notifyContacts) {
			try {
				invite = await grantEventContactAccess(newEvent, {
					sendEmail: true,
					origin: url.origin
				});
			} catch (err) {
				log.warn('Event created but contact invite failed', { err });
				invite = { invited: 0, emailed: 0, errors: [err?.message || 'Invite failed'] };
			}
		}

		return json({ ...newEvent, invite }, { status: 201 });
	} catch (error) {
		log.error('Failed to create event', { err: error });
		return json({ error: 'Failed to create event' }, { status: 500 });
	}
}
