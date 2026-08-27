import { json } from '@sveltejs/kit';
import { getSession } from '$lib/server/auth.js';
import { getUserByUsername } from '$lib/server/db.js';
import { resolveUserPermissions } from '$lib/server/permissions.js';

/** @type {import('./$types').RequestHandler} */
export async function GET({ cookies }) {
    const session = await getSession(cookies);
    if (!session) {
        return json({ authenticated: false }, { status: 401 });
    }

    const profile = await getUserByUsername(session.username);
    const permissions = resolveUserPermissions(
        profile?.role || session.role,
        profile?.permissions || session.permissions
    );

    return json({
        authenticated: true,
        user: {
            username: session.username,
            role: session.role,
            permissions
        }
    });
}
