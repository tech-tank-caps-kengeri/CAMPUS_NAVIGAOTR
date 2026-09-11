import { json } from '@sveltejs/kit';
import { getAuthenticatedUser } from '$lib/server/auth.js';

/** @type {import('./$types').RequestHandler} */
export async function GET({ cookies }) {
	const user = await getAuthenticatedUser(cookies);
	if (!user) {
		return json({ authenticated: false }, { status: 401 });
	}

	return json({
		authenticated: true,
		user: {
			username: user.username,
			role: user.role,
			permissions: user.permissions
		}
	});
}
