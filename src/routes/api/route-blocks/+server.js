import { json } from '@sveltejs/kit';
import {
	getRouteBlocks,
	getActiveRouteBlocks,
	createRouteBlock,
	validateRouteBlock
} from '$lib/server/route-blocks.js';
import { getAuthenticatedUser } from '$lib/server/auth.js';
import {
	userCanManageRoutes,
	userCanProposeRoutes,
	userCanApproveRoutes
} from '$lib/server/permissions.js';
import { BLOCKABLE_ROADS, getBlockableEntrances, getBlockablePlaces } from '$lib/route-blocks-catalog.js';
import { createLogger } from '$lib/server/logger.js';

const log = createLogger('api.route-blocks');

/** Public: active approved blocks only. Staff / contacts: full list + catalog. */
/** @type {import('./$types').RequestHandler} */
export async function GET({ url, cookies }) {
	const user = await getAuthenticatedUser(cookies);
	const canManage = userCanManageRoutes(user);
	const canPropose = userCanProposeRoutes(user);
	const includeCatalog = url.searchParams.get('catalog') === '1';

	if (canManage || canPropose) {
		const blocks = await getRouteBlocks();
		const body = {
			blocks,
			canApprove: userCanApproveRoutes(user),
			canApplyDirectly: canManage
		};
		if (includeCatalog) {
			body.roads = BLOCKABLE_ROADS;
			body.entrances = getBlockableEntrances();
			body.places = getBlockablePlaces();
		}
		return json(body, {
			headers: { 'Cache-Control': 'private, no-store' }
		});
	}

	const blocks = await getActiveRouteBlocks();
	return json(
		{ blocks },
		{
			headers: {
				'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=60'
			}
		}
	);
}

/** @type {import('./$types').RequestHandler} */
export async function POST({ request, cookies }) {
	const user = await getAuthenticatedUser(cookies);
	if (!userCanProposeRoutes(user)) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	try {
		const data = await request.json();
		const errors = validateRouteBlock(data);
		if (errors.length) {
			return json({ error: 'Validation failed', errors }, { status: 400 });
		}

		const canApply = userCanManageRoutes(user);
		const block = await createRouteBlock({
			...data,
			status: canApply ? data.status || 'approved' : 'pending',
			active: canApply ? data.active !== false : false,
			proposedBy: user.username
		});
		return json(block, { status: 201 });
	} catch (err) {
		log.error('Failed to create route block', { err });
		return json({ error: 'Failed to create block' }, { status: 500 });
	}
}
