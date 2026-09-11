import { json } from '@sveltejs/kit';
import { verifyCredentials, createSession } from '$lib/server/auth.js';
import { eventContactStillHasAccess } from '$lib/server/event-access.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.auth.login');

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
            log.warn('Login failed: invalid credentials', { username });
            return json({ error: 'Invalid credentials or admin access disabled' }, { status: 401 });
        }

        if (!(await eventContactStillHasAccess(user))) {
            log.warn('Login blocked: event contact access expired', { username: user.username });
            return json(
                {
                    error:
                        'Your event access has expired. Access is only valid through the event day. Contact CAPS Kengeri if you need help.'
                },
                { status: 403 }
            );
        }

        await createSession(cookies, user.username, user.role, user.permissions);
        log.info('Login successful', { username: user.username, role: user.role });

        return json({
            success: true,
            user: {
                username: user.username,
                role: user.role,
                permissions: user.permissions
            }
        });
    } catch (error) {
        log.error('Login request failed', { err: error });
        return json({ error: 'Login failed' }, { status: 500 });
    }
}
