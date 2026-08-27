import { json } from '@sveltejs/kit';
import { getEvents, createEvent, validateEvent } from '$lib/server/db.js';
import { canCreateEvents } from '$lib/server/auth.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.events');

/** @type {import('./$types').RequestHandler} */
export async function GET() {
    const events = await getEvents();
    return json(events, {
        headers: {
            'Cache-Control': 'public, max-age=30, s-maxage=120, stale-while-revalidate=300'
        }
    });
}

/** @type {import('./$types').RequestHandler} */
export async function POST({ request, cookies }) {
    // Check authentication for creating events
    if (!(await canCreateEvents(cookies))) {
        return json({ error: 'Forbidden' }, { status: 403 });
    }

    try {
        const eventData = await request.json();

        // Validate event data
        const errors = validateEvent(eventData);
        if (errors.length > 0) {
            return json({ error: 'Validation failed', errors }, { status: 400 });
        }

        const newEvent = await createEvent(eventData);
        return json(newEvent, { status: 201 });
    } catch (error) {
        log.error('Failed to create event', { err: error });
        return json({ error: 'Failed to create event' }, { status: 500 });
    }
}
