import * as THREE from 'three';
import maplibregl from 'maplibre-gl';

const GOOGLE_TILESET_URL = 'https://tile.googleapis.com/v1/3dtiles/root.json';
const CAMPUS_BBOX = { west: 77.433, south: 12.854, east: 77.446, north: 12.866 };

export class Google3DLoader {
	constructor(map, apiKey) {
		this.map = map;
		this.apiKey = apiKey;
		this.loadedGroups = new Map();
	}

	async loadIntoScene(scene) {
		console.log('Google3D: loadIntoScene starting');
		try {
			const url = `${GOOGLE_TILESET_URL}?key=${this.apiKey}`;
			const res = await fetch(url);
			if (!res.ok) { console.error('Google tileset fetch failed:', res.status); return; }
			const json = await res.json();
			if (!json.root) { console.error('Google3D: no root in tileset JSON'); return; }

			const tiles = [];
			this._findTiles(json.root, tiles);
			console.log(`Google3D: found ${tiles.length} candidate tiles for campus`);

			if (tiles.length === 0) {
				console.warn('Google3D: no tiles match campus area');
				return;
			}

			const results = await Promise.allSettled(
				tiles.map(info => this._fetchAndConvert(info))
			);
			let loaded = 0;
			for (const r of results) {
				if (r.status === 'fulfilled' && r.value) {
					scene.add(r.value);
					this.loadedGroups.set(r.value.userData.uri, r.value);
					loaded++;
				}
			}
			console.log(`Google3D: loaded ${loaded}/${tiles.length} tile groups into scene`);
		} catch (err) {
			console.error('Google3D tileset load failed:', err);
		}
	}

	_findTiles(node, results, depth = 0) {
		const region = this._getRegionRadians(node);
		if (!region) return;

		const [wRad, sRad, eRad, nRad] = region;
		const w = wRad * 180 / Math.PI, s = sRad * 180 / Math.PI;
		const e = eRad * 180 / Math.PI, n = nRad * 180 / Math.PI;

		if (w > CAMPUS_BBOX.east || e < CAMPUS_BBOX.west ||
			s > CAMPUS_BBOX.north || n < CAMPUS_BBOX.south) return;

		if (depth > 20) return;

		if (node.content) {
			const uri = node.content.uri || node.content.url;
			if (uri) results.push({ uri, region, transform: node.transform });
		}

		if (node.children) {
			for (const child of node.children)
				this._findTiles(child, results, depth + 1);
		}
	}

	_getRegionRadians(node) {
		const r = node.boundingVolume?.region;
		if (r) return r;
		const box = node.boundingVolume?.box;
		if (box) {
			const rx = Math.abs(box[3]), ry = Math.abs(box[7]);
			return [box[0] - rx, box[1] - ry, box[0] + rx, box[1] + ry];
		}
		return null;
	}

	async _fetchAndConvert(info) {
		const uri = info.uri;
		try {
			const baseUrl = GOOGLE_TILESET_URL.replace('/root.json', '');
			const tileUrl = uri.startsWith('http') ? uri : `${baseUrl}/${uri}`;
			const sep = tileUrl.includes('?') ? '&' : '?';
			const fullUrl = `${tileUrl}${sep}key=${this.apiKey}`;

			const res = await fetch(fullUrl);
			if (!res.ok) { return null; }
			const buffer = await res.arrayBuffer();
			const glbBuffer = this._extractGlb(buffer);
			if (!glbBuffer) { return null; }

			const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
			const loader = new GLTFLoader();
			const gltf = await new Promise((resolve, reject) => {
				loader.parse(glbBuffer, '', resolve, (err) => reject(new Error(err?.message || 'GLTF parse error')));
			});

			if (!gltf || !gltf.scene) { return null; }

			const MercatorCoordinate = maplibregl.MercatorCoordinate;

			const [wRad, sRad, eRad, nRad] = info.region;
			const cxLon = ((wRad + eRad) / 2) * 180 / Math.PI;
			const cyLat = ((sRad + nRad) / 2) * 180 / Math.PI;

			const merc = MercatorCoordinate.fromLngLat({ lng: cxLon, lat: cyLat }, 0);
			const meterScale = merc.meterInMercatorCoordinateUnits();

			const group = new THREE.Group();
			group.renderOrder = -1;
			group.userData.isGoogleTile = true;
			group.userData.uri = uri;
			group.add(gltf.scene);
			group.position.set(merc.x, merc.y, merc.z);
			group.scale.setScalar(meterScale);

			if (info.transform) {
				const t = info.transform;
				const mat = new THREE.Matrix4().set(
					t[0], t[1], t[2], t[3],
					t[4], t[5], t[6], t[7],
					t[8], t[9], t[10], t[11],
					t[12], t[13], t[14], t[15]
				);
				group.applyMatrix4(mat);
			}

			return group;
		} catch (err) {
			return null;
		}
	}

	_extractGlb(buffer) {
		const view = new DataView(buffer);
		const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
		if (magic === 'glTF') return buffer;
		if (!['b3dm', 'i3dm', 'pnts'].includes(magic)) return buffer;

		const ftJSONLen = view.getUint32(12, true);
		const ftBinLen = view.getUint32(16, true);
		const btJSONLen = view.getUint32(20, true);
		const btBinLen = view.getUint32(24, true);

		const offset = 28 + ftJSONLen + ftBinLen + btJSONLen + btBinLen;
		const total = view.getUint32(8, true);
		if (offset >= total) return null;
		return buffer.slice(offset);
	}

	destroy(scene) {
		for (const [, group] of this.loadedGroups) {
			scene.remove(group);
			group.traverse(child => {
				if (child.isMesh) {
					child.geometry?.dispose();
					if (Array.isArray(child.material))
						child.material.forEach(m => m.dispose());
					else
						child.material?.dispose();
				}
			});
		}
		this.loadedGroups.clear();
	}
}
