import { redirect } from '@sveltejs/kit';
import { getSession, deleteSession } from '$lib/server/auth.js';
import { getUserByUsername } from '$lib/server/db.js';
import { resolveUserPermissions } from '$lib/server/permissions.js';
import { eventContactStillHasAccess } from '$lib/server/event-access.js';

/** @type {import('./$types').PageServerLoad} */
export async function load({ cookies }) {
	const session = await getSession(cookies);
	if (!session) {
		throw redirect(303, '/admin');
	}

	const profile = await getUserByUsername(session.username);
	const role = profile?.role || session.role;
	const permissions = resolveUserPermissions(role, profile?.permissions || session.permissions);
	const user = {
		username: session.username,
		role,
		permissions,
		isActive: profile?.isActive !== false
	};

	if (!(await eventContactStillHasAccess(user))) {
		await deleteSession(cookies);
		throw redirect(303, '/admin?expired=1');
	}

	return { user };
}
