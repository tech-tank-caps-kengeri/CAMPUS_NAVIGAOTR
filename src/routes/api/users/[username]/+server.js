import { json } from '@sveltejs/kit';
import { updateUser, deleteUser } from '$lib/server/db.js';
import { hasRole, getSession } from '$lib/server/auth.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.users');

/** @type {import('./$types').RequestHandler} */
export async function PUT({ params, request, cookies }) {
    if (!(await hasRole(cookies, ['admin']))) {
        return json({ error: 'Forbidden' }, { status: 403 });
    }

    try {
        const { username } = params;
        const userData = await request.json();

        if (!userData.role) {
            return json({ error: 'Role is required' }, { status: 400 });
        }

        const updated = await updateUser(username, userData);
        if (!updated) {
            return json({ error: 'User not found' }, { status: 404 });
        }

        return json(updated);
    } catch (error) {
        log.error('Failed to update user', { username: params.username, err: error });
        return json({ error: 'Failed to update user' }, { status: 500 });
    }
}

/** @type {import('./$types').RequestHandler} */
export async function DELETE({ params, cookies }) {
    if (!(await hasRole(cookies, ['admin']))) {
        return json({ error: 'Forbidden' }, { status: 403 });
    }

    try {
        const { username } = params;

        // Prevent self-deletion
        const session = await getSession(cookies);
        if (session && session.username === username) {
            return json({ error: 'Cannot delete your own user account' }, { status: 400 });
        }

        const success = await deleteUser(username);
        if (!success) {
            return json({ error: 'User not found' }, { status: 404 });
        }

        return json({ success: true });
    } catch (error) {
        log.error('Failed to delete user', { username: params.username, err: error });
        return json({ error: 'Failed to delete user' }, { status: 500 });
    }
}
