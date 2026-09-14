import fs from 'fs';
import path from 'path';
import { getRedisClient } from './db.js';
import { normalizePolygonRing } from '../route-block-geometry.js';
export { validateRouteBlock } from '../route-block-validate.js';

const BLOCKS_FILE = path.resolve('src/lib/server/data/route-blocks.json');
const CACHE_KEY = 'route-blocks';
const CACHE_TTL = 60;

function readFileBlocks() {
	try {
		if (!fs.existsSync(BLOCKS_FILE)) return [];
		const data = JSON.parse(fs.readFileSync(BLOCKS_FILE, 'utf8'));
		return Array.isArray(data) ? data : [];
	} catch {
		return [];
	}
}

function writeFileBlocks(list) {
	fs.writeFileSync(BLOCKS_FILE, JSON.stringify(list, null, 2), 'utf8');
}

async function invalidateCache() {
	try {
		const redis = await getRedisClient();
		if (redis?.isOpen) await redis.del(CACHE_KEY);
	} catch {
		/* non-fatal */
	}
}

export async function getRouteBlocks() {
	try {
		const redis = await getRedisClient();
		if (redis?.isOpen) {
			try {
				const cached = await redis.get(CACHE_KEY);
				if (cached) return JSON.parse(cached);
			} catch {
				/* continue */
			}
		}

		const list = readFileBlocks();
		if (redis?.isOpen) {
			try {
				await redis.set(CACHE_KEY, JSON.stringify(list), { EX: CACHE_TTL });
			} catch {
				/* non-fatal */
			}
		}
		return list;
	} catch {
		return readFileBlocks();
	}
}

function isApprovedStatus(status) {
	return !status || status === 'approved';
}

export async function getActiveRouteBlocks() {
	const today = new Date().toISOString().split('T')[0];
	const all = await getRouteBlocks();
	return all.filter(
		(b) =>
			b.active !== false &&
			isApprovedStatus(b.status) &&
			(!b.until || b.until >= today)
	);
}

function sanitizeGeometry(type, geometry, radiusMeters) {
	if (type === 'custom') {
		const coords = geometry?.coordinates;
		if (!Array.isArray(coords) || coords.length < 2) return null;
		return {
			type: 'Point',
			coordinates: [Number(coords[0]), Number(coords[1])]
		};
	}
	if (type === 'area') {
		const ring =
			geometry?.type === 'Polygon'
				? normalizePolygonRing(geometry.coordinates?.[0] || geometry.coordinates)
				: normalizePolygonRing(geometry?.coordinates);
		if (!ring) return null;
		return { type: 'Polygon', coordinates: [ring] };
	}
	return null;
}

export async function createRouteBlock(data) {
	const needsApproval = data.status === 'pending';
	const type = data.type;
	const geometry = sanitizeGeometry(type, data.geometry, data.radiusMeters);
	const block = {
		id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
		type,
		targetId:
			data.targetId ||
			(type === 'custom'
				? `custom:${Date.now()}`
				: type === 'area'
					? `area:${Date.now()}`
					: ''),
		label: data.label || data.targetId || (type === 'area' ? 'Construction area' : 'Custom block'),
		reason: data.reason || '',
		until: data.until || null,
		active: needsApproval ? false : data.active !== false,
		status: data.status || 'approved',
		proposedBy: data.proposedBy || null,
		approvedBy: data.approvedBy || null,
		eventId: data.eventId || null,
		geometry: geometry || null,
		radiusMeters:
			type === 'custom' ? Math.max(5, Math.min(200, Number(data.radiusMeters) || 25)) : null,
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString()
	};

	const list = readFileBlocks();
	list.unshift(block);
	writeFileBlocks(list);
	await invalidateCache();
	return block;
}

export async function updateRouteBlock(id, patch) {
	const list = readFileBlocks();
	const idx = list.findIndex((b) => b.id === id);
	if (idx < 0) return null;
	const update = { ...patch, updatedAt: new Date().toISOString() };
	delete update.id;
	delete update.createdAt;
	if (update.geometry != null || update.type || update.radiusMeters != null) {
		const type = update.type || list[idx].type;
		const geom = update.geometry !== undefined ? update.geometry : list[idx].geometry;
		const radius =
			update.radiusMeters !== undefined ? update.radiusMeters : list[idx].radiusMeters;
		update.geometry = sanitizeGeometry(type, geom, radius);
		if (type === 'custom') {
			update.radiusMeters = Math.max(5, Math.min(200, Number(radius) || 25));
		}
	}
	list[idx] = { ...list[idx], ...update };
	writeFileBlocks(list);
	await invalidateCache();
	return list[idx];
}

export async function deleteRouteBlock(id) {
	const list = readFileBlocks();
	const next = list.filter((b) => b.id !== id);
	if (next.length === list.length) return false;
	writeFileBlocks(next);
	await invalidateCache();
	return true;
}
