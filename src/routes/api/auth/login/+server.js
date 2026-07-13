import { json } from '@sveltejs/kit';
import { verifyCredentials, createSession } from '$lib/server/auth.js';

/** @type {import('./$types').RequestHandler} */
export async function POST({ request, cookies }) {
    try {
        const { username, password } = await request.json();

        if (!username || !password) {
            return json({ error: 'Username and password required' }, { status: 400 });
        }

        // Verify credentials
        const user = await verifyCredentials(username, password);
        if (!user) {
            return json({ error: 'Invalid credentials or admin access disabled' }, { status: 401 });
        }

        // Create session
        await createSession(cookies, user.username, user.role);

        return json({
            success: true,
            user: { username }
        });
    } catch (error) {
        console.error('Login error:', error);
        return json({ error: 'Login failed' }, { status: 500 });
    }
}
