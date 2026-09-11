import { json } from '@sveltejs/kit';
import { updateRouteBlock, deleteRouteBlock } from '$lib/server/route-blocks.js';
import { getAuthenticatedUser, canManageRoutes } from '$lib/server/auth.js';
import { userCanManageRoutes, userCanApproveRoutes } from '$lib/server/permissions.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.route-blocks');

/** @type {import('./$types').RequestHandler} */
export async function PATCH({ params, request, cookies }) {
	const user = await getAuthenticatedUser(cookies);
	const canManage = userCanManageRoutes(user);
	const canApprove = userCanApproveRoutes(user);

	if (!canManage && !canApprove) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	try {
		const patch = await request.json();

		if (patch.status === 'approved' || patch.status === 'rejected') {
			if (!canApprove) {
				return json({ error: 'Only Super Admin can approve route block requests' }, { status: 403 });
			}
			const next = {
				status: patch.status,
				approvedBy: user.username,
				active: patch.status === 'approved' ? true : false
			};
			if (patch.until !== undefined) next.until = patch.until;
			if (patch.reason !== undefined) next.reason = patch.reason;
			const updated = await updateRouteBlock(params.id, next);
			if (!updated) return json({ error: 'Not found' }, { status: 404 });
			return json(updated);
		}

		if (!canManage) {
			return json({ error: 'Forbidden' }, { status: 403 });
		}

		const updated = await updateRouteBlock(params.id, patch);
		if (!updated) return json({ error: 'Not found' }, { status: 404 });
		return json(updated);
	} catch (err) {
		log.error('Failed to update route block', { blockId: params.id, err });
		return json({ error: 'Failed to update' }, { status: 500 });
	}
}

/** @type {import('./$types').RequestHandler} */
export async function DELETE({ params, cookies }) {
	if (!(await canManageRoutes(cookies))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	const ok = await deleteRouteBlock(params.id);
	if (!ok) return json({ error: 'Not found' }, { status: 404 });
	return json({ ok: true });
}
