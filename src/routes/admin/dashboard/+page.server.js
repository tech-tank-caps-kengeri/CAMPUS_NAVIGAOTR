import { redirect } from '@sveltejs/kit';
import { getSession } from '$lib/server/auth.js';

/** @type {import('./$types').PageServerLoad} */
export async function load({ cookies }) {
    const session = await getSession(cookies);
    // Redirect to login if not authenticated
    if (!session) {
        throw redirect(303, '/admin');
    }

    return {
        user: {
            username: session.username,
            role: session.role
        }
    };
}
