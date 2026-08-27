import { json } from '@sveltejs/kit';
import { getUsers, createUser } from '$lib/server/db.js';
import { hasRole } from '$lib/server/auth.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.users');

/** @type {import('./$types').RequestHandler} */
export async function GET({ cookies }) {
    if (!(await hasRole(cookies, ['admin']))) {
        return json({ error: 'Forbidden' }, { status: 403 });
    }

    try {
        const users = await getUsers();
        return json(users);
    } catch (error) {
        log.error('Failed to list users', { err: error });
        return json({ error: 'Failed to list users' }, { status: 500 });
    }
}

/** @type {import('./$types').RequestHandler} */
export async function POST({ request, cookies }) {
    if (!(await hasRole(cookies, ['admin']))) {
        return json({ error: 'Forbidden' }, { status: 403 });
    }

    try {
        const userData = await request.json();
        
        if (!userData.username || !userData.password || !userData.role) {
            return json({ error: 'Username, password and role are required' }, { status: 400 });
        }

        const newUser = await createUser(userData);
        return json(newUser, { status: 201 });
    } catch (error) {
        log.error('Failed to create user', { username: userData.username, err: error });
        return json({ error: error.message || 'Failed to create user' }, { status: 500 });
    }
}
