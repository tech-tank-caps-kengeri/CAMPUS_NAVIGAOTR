import { json } from '@sveltejs/kit';
import { getEventById, updateEvent, deleteEvent, validateEvent } from '$lib/server/db.js';
import { canEditEvent, canCreateEvents, getAuthenticatedUser } from '$lib/server/auth.js';
import { isFullAccessRole } from '$lib/server/permissions.js';
import {
	grantEventContactAccess,
	refreshContactsForEvent
} from '$lib/server/event-access.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.events');

function sanitizeEventWrite(eventData, { isContact }) {
	const { notifyContacts: _n, id: _id, createdAt: _c, ...rest } = eventData || {};
	if (!isContact) return rest;
	// Event contacts may update details + visibility, not reassign ownership fields beyond emails they already have
	return {
		title: rest.title,
		description: rest.description,
		date: rest.date,
		time: rest.time,
		location: rest.location,
		poster: rest.poster,
		facultyPocName: rest.facultyPocName,
		facultyPocPhone: rest.facultyPocPhone,
		facultyPocEmail: rest.facultyPocEmail,
		studentPocName1: rest.studentPocName1,
		studentPocPhone1: rest.studentPocPhone1,
		studentPocEmail1: rest.studentPocEmail1,
		studentPocName2: rest.studentPocName2,
		studentPocPhone2: rest.studentPocPhone2,
		studentPocEmail2: rest.studentPocEmail2,
		hidden: rest.hidden === true
	};
}

/** @type {import('./$types').RequestHandler} */
export async function PUT({ params, request, cookies, url }) {
	if (!(await canEditEvent(cookies, params.id))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	try {
		const user = await getAuthenticatedUser(cookies);
		const body = await request.json();
		const notifyContacts = body.notifyContacts === true && isFullAccessRole(user?.role);
		const isContact = user?.role === 'event_contact';
		const eventData = sanitizeEventWrite(body, { isContact });
		const { id } = params;

		const errors = validateEvent(eventData);
		if (errors.length > 0) {
			return json({ error: 'Validation failed', errors }, { status: 400 });
		}

		const existing = await getEventById(id);
		if (!existing) {
			return json({ error: 'Event not found' }, { status: 404 });
		}

		const merged = { ...existing, ...eventData, id };
		const updatedEvent = await updateEvent(id, merged);
		if (!updatedEvent) {
			return json({ error: 'Event not found' }, { status: 404 });
		}

		await refreshContactsForEvent(id);

		let invite = null;
		if (notifyContacts) {
			try {
				invite = await grantEventContactAccess(updatedEvent, {
					sendEmail: true,
					origin: url.origin
				});
			} catch (err) {
				log.warn('Event updated but contact invite failed', { err });
				invite = { invited: 0, emailed: 0, errors: [err?.message || 'Invite failed'] };
			}
		}

		return json({ ...updatedEvent, invite });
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
