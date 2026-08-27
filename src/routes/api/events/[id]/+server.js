import { json } from '@sveltejs/kit';
import { updateEvent, deleteEvent, validateEvent } from '$lib/server/db.js';
import { canEditEvent, canCreateEvents } from '$lib/server/auth.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.events');

/** @type {import('./$types').RequestHandler} */
export async function PUT({ params, request, cookies }) {
	if (!(await canEditEvent(cookies, params.id))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	try {
		const eventData = await request.json();
		const { id } = params;

		const errors = validateEvent(eventData);
		if (errors.length > 0) {
			return json({ error: 'Validation failed', errors }, { status: 400 });
		}

		const updatedEvent = await updateEvent(id, eventData);
		if (!updatedEvent) {
			return json({ error: 'Event not found' }, { status: 404 });
		}

		return json(updatedEvent);
	} catch (error) {
		log.error('Failed to update event', { eventId: params.id, err: error });
		return json({ error: 'Failed to update event' }, { status: 500 });
	}
}

/** @type {import('./$types').RequestHandler} */
export async function DELETE({ params, cookies }) {
	if (!(await canCreateEvents(cookies))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	try {
		const { id } = params;
		const success = await deleteEvent(id);
		if (!success) {
			return json({ error: 'Event not found' }, { status: 404 });
		}

		return json({ success: true });
	} catch (error) {
		log.error('Failed to delete event', { eventId: params.id, err: error });
		return json({ error: 'Failed to delete event' }, { status: 500 });
	}
}
