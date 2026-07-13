import { json } from '@sveltejs/kit';
import { deleteSession, getSessionFromCookies } from '$lib/server/auth.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ cookies }) {
    await deleteSession(cookies);
    return json({ success: true });
}
