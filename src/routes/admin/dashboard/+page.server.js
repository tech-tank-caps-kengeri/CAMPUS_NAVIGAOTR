import { redirect } from '@sveltejs/kit';
import { getSession } from '$lib/server/auth.js';
import { getUserByUsername } from '$lib/server/db.js';
import { resolveUserPermissions } from '$lib/server/permissions.js';

/** @type {import('./$types').PageServerLoad} */
export async function load({ cookies }) {
	const session = await getSession(cookies);
	if (!session) {
		throw redirect(303, '/admin');
	}

	const profile = await getUserByUsername(session.username);
	const permissions = resolveUserPermissions(
		profile?.role || session.role,
		profile?.permissions || session.permissions
	);

	return {
		user: {
			username: session.username,
			role: session.role,
			permissions
		}
	};
}
