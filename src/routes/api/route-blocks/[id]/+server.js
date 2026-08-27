import { json } from '@sveltejs/kit';
import { updateRouteBlock, deleteRouteBlock } from '$lib/server/route-blocks.js';
import { canManageRoutes } from '$lib/server/auth.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.route-blocks');

/** @type {import('./$types').RequestHandler} */
export async function PATCH({ params, request, cookies }) {
	if (!(await canManageRoutes(cookies))) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	try {
		const patch = await request.json();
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
