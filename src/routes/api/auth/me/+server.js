import { json } from '@sveltejs/kit';
import { isAuthenticated, getSession, getSessionFromCookies } from '$lib/server/auth.js';

/** @type {import('./$types').RequestHandler} */
export async function GET({ cookies }) {
    const session = await getSession(cookies);
    if (!session) {
        return json({ authenticated: false }, { status: 401 });
    }

    return json({
        authenticated: true,
        user: {
            username: session.username,
            role: session.role
        }
    });
}
