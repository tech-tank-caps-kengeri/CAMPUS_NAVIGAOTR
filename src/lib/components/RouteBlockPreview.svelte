<script>
	import { onMount, onDestroy, tick, createEventDispatcher } from 'svelte';
	import { browser } from '$app/environment';
	import maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { OUTDOOR_WALKWAYS } from '$lib/outdoor-walkways-data.js';
	import { getBlockPreview } from '$lib/route-blocks-catalog.js';

	/** @type {'road' | 'entrance' | 'place' | 'custom' | 'area'} */
	export let type = 'road';
	export let targetId = '';
	/** Compact height for list cards */
	export let compact = false;
	/** GeoJSON Point / Polygon or raw coords for custom & area */
	export let geometry = null;
	export let radiusMeters = 25;
	/** Allow clicking the map to place a pin (custom) or draw a polygon (area) */
	export let interactiveDraw = false;
	export let label = '';

	const dispatch = createEventDispatcher();

	let mapEl;
	let map;
	let markers = [];
	let ready = false;
	/** @type {[number, number][]} */
	let draftVertices = [];
	let suppressMapClick = false;
	let seededFromGeometry = false;
	let isDragging = false;

	function openRingFromGeometry(g) {
		const raw = g?.type === 'Polygon' ? g.coordinates?.[0] : null;
		if (!Array.isArray(raw) || raw.length < 3) return [];
		const ring = raw.map((c) => [Number(c[0]), Number(c[1])]);
		const first = ring[0];
		const last = ring[ring.length - 1];
		if (first[0] === last[0] && first[1] === last[1]) return ring.slice(0, -1);
		return ring;
	}

	function emitAreaFromDraft() {
		if (draftVertices.length >= 3) {
			dispatch('geometry', {
				geometry: { type: 'Polygon', coordinates: [[...draftVertices, draftVertices[0]]] }
			});
		} else {
			dispatch('geometry', { geometry: null, draftCount: draftVertices.length });
		}
	}

	$: preview = getBlockPreview(type, targetId, {
		geometry,
		radiusMeters,
		label,
		ring:
			type === 'area' && Array.isArray(geometry?.coordinates?.[0])
				? geometry.coordinates[0]
				: type === 'area' && Array.isArray(geometry?.coordinates)
					? geometry.coordinates
					: draftVertices.length >= 3
						? draftVertices
						: null,
		point: type === 'custom' && Array.isArray(geometry?.coordinates) ? geometry.coordinates : null
	});
	$: if (ready && map && !isDragging) syncPreview(preview);
	$: if (ready && map && interactiveDraw && (type === 'custom' || type === 'area')) {
		map.getCanvas().style.cursor = 'crosshair';
	} else if (ready && map) {
		map.getCanvas().style.cursor = '';
	}
	$: if (
		interactiveDraw &&
		type === 'area' &&
		geometry &&
		!seededFromGeometry &&
		draftVertices.length === 0
	) {
		const seeded = openRingFromGeometry(geometry);
		if (seeded.length) {
			draftVertices = seeded;
			seededFromGeometry = true;
		}
	}

	const OLA_STYLE =
		'https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json';
	const OLA_API_KEY = import.meta.env.VITE_OLA_MAPS_API_KEY;
	const useClassicMode =
		typeof window !== 'undefined' ? localStorage.getItem('cn_classic_mode') === 'true' : false;

	function createOlaTransformRequest() {
		return (url) => {
			if (url.startsWith('https://api.olamaps.io')) {
				if (useClassicMode) {
					const separator = url.includes('?') ? '&' : '?';
					return { url: `${url}${separator}api_key=${OLA_API_KEY}` };
				}
				const cleanUrl = url.replace(/[?&]api_key=[^&]+/, '');
				const origin = typeof window !== 'undefined' ? window.location.origin : '';
				return {
					url: new URL(`/api/ola-proxy?url=${encodeURIComponent(cleanUrl)}`, origin).toString()
				};
			}
			return { url };
		};
	}

	function onMapClick(e) {
		if (!interactiveDraw || suppressMapClick) return;
		const lngLat = [e.lngLat.lng, e.lngLat.lat];
		if (type === 'custom') {
			dispatch('geometry', {
				geometry: { type: 'Point', coordinates: lngLat },
				radiusMeters
			});
			return;
		}
		if (type === 'area') {
			draftVertices = [...draftVertices, lngLat];
			seededFromGeometry = true;
			emitAreaFromDraft();
		}
	}

	export function clearDraft() {
		draftVertices = [];
		seededFromGeometry = true;
		dispatch('geometry', { geometry: null });
	}

	export function undoVertex() {
		if (type !== 'area' || !draftVertices.length) return;
		draftVertices = draftVertices.slice(0, -1);
		emitAreaFromDraft();
	}

	function addDraggableVertex(coords, index) {
		const el = document.createElement('div');
		el.className = 'preview-vertex-handle';
		el.title = 'Drag to move this corner';
		const marker = new maplibregl.Marker({ element: el, draggable: true })
			.setLngLat(coords)
			.addTo(map);
		marker.on('dragstart', () => {
			suppressMapClick = true;
			isDragging = true;
		});
		marker.on('drag', () => {
			const ll = marker.getLngLat();
			draftVertices[index] = [ll.lng, ll.lat];
			draftVertices = [...draftVertices];
			// Live outline while dragging (preview reacts via draft ring in getBlockPreview extras)
			if (draftVertices.length >= 3 && map.getSource('block-highlight')) {
				const ring = [...draftVertices, draftVertices[0]];
				const liveFeatures = [
					{
						type: 'Feature',
						properties: { role: 'area' },
						geometry: { type: 'Polygon', coordinates: [ring] }
					}
				];
				for (const line of getBlockPreview('area', '', { ring })?.lines || []) {
					liveFeatures.push({
						type: 'Feature',
						properties: { role: 'blocked' },
						geometry: { type: 'LineString', coordinates: line }
					});
				}
				map.getSource('block-highlight').setData({
					type: 'FeatureCollection',
					features: liveFeatures
				});
			}
		});
		marker.on('dragend', () => {
			const ll = marker.getLngLat();
			draftVertices[index] = [ll.lng, ll.lat];
			draftVertices = [...draftVertices];
			isDragging = false;
			emitAreaFromDraft();
			setTimeout(() => {
				suppressMapClick = false;
			}, 150);
		});
		markers.push(marker);
	}

	function addDraggablePin(coords) {
		const el = document.createElement('div');
		el.className = 'preview-blocked-door';
		el.textContent = 'PIN';
		el.title = 'Drag to move';
		const marker = new maplibregl.Marker({ element: el, draggable: true })
			.setLngLat(coords)
			.addTo(map);
		marker.on('dragstart', () => {
			suppressMapClick = true;
			isDragging = true;
		});
		marker.on('dragend', () => {
			const ll = marker.getLngLat();
			isDragging = false;
			dispatch('geometry', {
				geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] },
				radiusMeters
			});
			setTimeout(() => {
				suppressMapClick = false;
			}, 150);
		});
		markers.push(marker);
	}

	onMount(async () => {
		if (!browser || !mapEl) return;
		await tick();
		map = new maplibregl.Map({
			container: mapEl,
			style: OLA_STYLE,
			center: [77.4388, 12.8619],
			zoom: 16.2,
			pitch: 45,
			bearing: 0,
			interactive: true,
			attributionControl: false,
			transformRequest: createOlaTransformRequest()
		});
		map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
		map.on('load', () => {
			addContextWalkways();
			ready = true;
			syncPreview(preview);
		});
		map.on('click', onMapClick);
	});

	onDestroy(() => {
		clearMarkers();
		if (map) {
			map.off('click', onMapClick);
			map.remove();
			map = null;
		}
	});

	function clearMarkers() {
		for (const m of markers) m.remove();
		markers = [];
	}

	function addContextWalkways() {
		if (!map.getSource('context-walkways')) {
			map.addSource('context-walkways', {
				type: 'geojson',
				data: {
					type: 'FeatureCollection',
					features: OUTDOOR_WALKWAYS.filter((l) => l.length >= 2).map((coordinates) => ({
						type: 'Feature',
						properties: {},
						geometry: { type: 'LineString', coordinates }
					}))
				}
			});
			map.addLayer({
				id: 'context-walkways',
				type: 'line',
				source: 'context-walkways',
				paint: {
					'line-color': '#94a3b8',
					'line-width': 2,
					'line-opacity': 0.45
				}
			});
		}
	}

	function ensureHighlightSource(data) {
		if (map.getSource('block-highlight')) {
			map.getSource('block-highlight').setData(data);
			return;
		}
		map.addSource('block-highlight', { type: 'geojson', data });
		map.addLayer({
			id: 'block-highlight-fill',
			type: 'fill',
			source: 'block-highlight',
			filter: ['==', ['geometry-type'], 'Polygon'],
			paint: {
				'fill-color': '#ef4444',
				'fill-opacity': 0.22
			}
		});
		map.addLayer({
			id: 'block-highlight-outline',
			type: 'line',
			source: 'block-highlight',
			filter: ['==', ['geometry-type'], 'Polygon'],
			paint: {
				'line-color': '#dc2626',
				'line-width': 2.5,
				'line-opacity': 0.9
			}
		});
		map.addLayer({
			id: 'block-highlight-glow',
			type: 'line',
			source: 'block-highlight',
			filter: ['==', ['geometry-type'], 'LineString'],
			paint: {
				'line-color': '#ef4444',
				'line-width': 10,
				'line-opacity': 0.25,
				'line-blur': 2
			}
		});
		map.addLayer({
			id: 'block-highlight-line',
			type: 'line',
			source: 'block-highlight',
			filter: ['==', ['geometry-type'], 'LineString'],
			paint: {
				'line-color': '#dc2626',
				'line-width': 5,
				'line-opacity': 0.95
			}
		});
		map.addLayer({
			id: 'block-highlight-point',
			type: 'circle',
			source: 'block-highlight',
			filter: ['==', ['geometry-type'], 'Point'],
			paint: {
				'circle-radius': 9,
				'circle-color': '#dc2626',
				'circle-stroke-width': 3,
				'circle-stroke-color': '#fff'
			}
		});
	}

	function syncPreview(p) {
		if (!map || !map.isStyleLoaded()) return;
		clearMarkers();

		const features = [];
		const drawVerts =
			interactiveDraw && type === 'area'
				? draftVertices.length
					? draftVertices
					: openRingFromGeometry(geometry)
				: [];

		// Show in-progress area vertices even before a closed polygon exists
		if (interactiveDraw && type === 'area' && drawVerts.length && (!p || p.kind !== 'area')) {
			if (drawVerts.length >= 2) {
				features.push({
					type: 'Feature',
					properties: { role: 'draft' },
					geometry: { type: 'LineString', coordinates: drawVerts }
				});
			}
			ensureHighlightSource({ type: 'FeatureCollection', features });
			drawVerts.forEach((coords, i) => addDraggableVertex(coords, i));
			return;
		}

		if (!p) {
			ensureHighlightSource({ type: 'FeatureCollection', features: [] });
			if (!interactiveDraw || (type !== 'custom' && type !== 'area')) {
				map.easeTo({ center: [77.4388, 12.8619], zoom: 15.8, duration: 400 });
			}
			return;
		}

		if ((p.kind === 'road' || p.kind === 'custom' || p.kind === 'area') && p.lines) {
			for (const coordinates of p.lines) {
				features.push({
					type: 'Feature',
					properties: { role: 'blocked' },
					geometry: { type: 'LineString', coordinates }
				});
			}
		}
		if (p.kind === 'custom') {
			if (p.circle) {
				features.push({
					type: 'Feature',
					properties: { role: 'radius' },
					geometry: { type: 'Polygon', coordinates: [p.circle] }
				});
			}
			if (p.point) {
				if (interactiveDraw) {
					addDraggablePin(p.point);
				} else {
					features.push({
						type: 'Feature',
						properties: { role: 'blocked' },
						geometry: { type: 'Point', coordinates: p.point }
					});
					const pin = document.createElement('div');
					pin.className = 'preview-blocked-door';
					pin.textContent = 'PIN';
					markers.push(new maplibregl.Marker({ element: pin }).setLngLat(p.point).addTo(map));
				}
			}
		}
		if (p.kind === 'area' && p.ring) {
			features.push({
				type: 'Feature',
				properties: { role: 'area' },
				geometry: { type: 'Polygon', coordinates: [p.ring] }
			});
			const verts = interactiveDraw && draftVertices.length ? draftVertices : p.ring.slice(0, -1);
			if (interactiveDraw) {
				ensureHighlightSource({ type: 'FeatureCollection', features });
				verts.forEach((coords, i) => addDraggableVertex(coords, i));
				return;
			}
			for (const coords of verts) {
				features.push({
					type: 'Feature',
					properties: { role: 'vertex' },
					geometry: { type: 'Point', coordinates: coords }
				});
			}
		}
		if (p.kind === 'entrance' && p.point) {
			features.push({
				type: 'Feature',
				properties: { role: 'blocked' },
				geometry: { type: 'Point', coordinates: p.point }
			});
			for (const sib of p.siblings || []) {
				if (sib.blocked) continue;
				const el = document.createElement('div');
				el.className = 'preview-alt-door';
				el.title = `Still open: ${sib.label}`;
				el.textContent = 'Open';
				markers.push(new maplibregl.Marker({ element: el }).setLngLat(sib.coords).addTo(map));
			}
			const blockedEl = document.createElement('div');
			blockedEl.className = 'preview-blocked-door';
			blockedEl.textContent = 'BLOCKED';
			markers.push(new maplibregl.Marker({ element: blockedEl }).setLngLat(p.point).addTo(map));
		}
		if (p.kind === 'place') {
			for (const coords of p.points || [p.point]) {
				features.push({
					type: 'Feature',
					properties: { role: 'blocked' },
					geometry: { type: 'Point', coordinates: coords }
				});
				const blockedEl = document.createElement('div');
				blockedEl.className = 'preview-blocked-door';
				blockedEl.textContent = 'CLOSED';
				markers.push(new maplibregl.Marker({ element: blockedEl }).setLngLat(coords).addTo(map));
			}
		}

		ensureHighlightSource({ type: 'FeatureCollection', features });

		if (p.bounds && !interactiveDraw) {
			map.fitBounds(p.bounds, { padding: compact ? 28 : 48, duration: 500, maxZoom: 18.5 });
		}
	}

	$: kindLabel =
		preview?.kind === 'road'
			? 'Road / walkway'
			: preview?.kind === 'place'
				? 'Building / block'
				: preview?.kind === 'custom'
					? 'Custom spot'
					: preview?.kind === 'area'
						? 'Construction area'
						: 'Entrance';
</script>

<div class="preview-shell" class:compact>
	{#if preview}
		<div class="preview-banner">
			<span class="preview-kicker">{kindLabel}</span>
			<strong class="preview-title">{preview.label}</strong>
			<p class="preview-desc">{preview.description}</p>
		</div>
	{:else}
		<div class="preview-banner empty">
			<span class="preview-kicker">Preview</span>
			{#if interactiveDraw && type === 'custom'}
				<strong class="preview-title">Click the map to place a pin</strong>
				<p class="preview-desc">Walkways within the radius will be blocked. Drag the PIN to adjust.</p>
			{:else if interactiveDraw && type === 'area'}
				<strong class="preview-title">Click corners to draw an area</strong>
				<p class="preview-desc">
					Add at least 3 points, then drag the red handles to reshape. Only path sections inside the
					area are blocked — not the whole road.
					{#if draftVertices.length}
						({draftVertices.length} corner{draftVertices.length === 1 ? '' : 's'})
					{/if}
				</p>
			{:else}
				<strong class="preview-title">Select a road or entrance</strong>
				<p class="preview-desc">The map will highlight exactly what navigation will avoid.</p>
			{/if}
		</div>
	{/if}
	<div class="preview-map" class:compact class:draw-mode={interactiveDraw && (type === 'custom' || type === 'area')} bind:this={mapEl}></div>
	{#if interactiveDraw && type === 'area'}
		<div class="draw-tools">
			<button type="button" class="draw-btn" disabled={!draftVertices.length} on:click={undoVertex}>
				Undo point
			</button>
			<button type="button" class="draw-btn" disabled={!draftVertices.length} on:click={clearDraft}>
				Clear area
			</button>
		</div>
	{/if}
	{#if interactiveDraw && type === 'custom'}
		<div class="draw-tools">
			<button type="button" class="draw-btn" disabled={!geometry} on:click={clearDraft}>
				Clear pin
			</button>
		</div>
	{/if}
	{#if preview?.kind === 'road' || preview?.kind === 'custom' || preview?.kind === 'area'}
		<div class="preview-legend">
			<span class="leg-item"><i class="swatch context"></i> Other campus paths</span>
			<span class="leg-item"><i class="swatch blocked"></i> Will be blocked</span>
			{#if preview?.kind === 'custom' || preview?.kind === 'area'}
				<span class="leg-item"><i class="swatch area"></i> Block zone</span>
			{/if}
		</div>
	{:else if preview?.kind === 'entrance'}
		<div class="preview-legend">
			<span class="leg-item"><i class="swatch blocked"></i> Blocked door</span>
			<span class="leg-item"><i class="swatch open"></i> Still open (if any)</span>
		</div>
	{:else if preview?.kind === 'place'}
		<div class="preview-legend">
			<span class="leg-item"><i class="swatch blocked"></i> Entire block closed</span>
		</div>
	{/if}
</div>

<style>
	.preview-shell {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
	}

	.preview-banner {
		background: #fff7ed;
		border: 1px solid #fed7aa;
		border-radius: 12px;
		padding: 12px 14px;
	}

	.preview-banner.empty {
		background: #f8fafc;
		border-color: #e2e8f0;
	}

	.preview-kicker {
		display: block;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: #c2410c;
		margin-bottom: 4px;
	}

	.preview-banner.empty .preview-kicker {
		color: #64748b;
	}

	.preview-title {
		display: block;
		font-size: 16px;
		color: #9a3412;
		margin-bottom: 4px;
	}

	.preview-banner.empty .preview-title {
		color: #334155;
	}

	.preview-desc {
		margin: 0;
		font-size: 13px;
		line-height: 1.4;
		color: #7c2d12;
	}

	.preview-banner.empty .preview-desc {
		color: #64748b;
	}

	.preview-map {
		height: 320px;
		border-radius: 12px;
		overflow: hidden;
		border: 1px solid #e2e8f0;
		background: #e2e8f0;
	}

	.preview-map.draw-mode {
		border-color: #f97316;
		box-shadow: 0 0 0 2px rgba(249, 115, 22, 0.25);
	}

	.preview-map.compact {
		height: 180px;
	}

	.draw-tools {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.draw-btn {
		font-size: 12px;
		font-weight: 600;
		padding: 6px 10px;
		border-radius: 8px;
		border: 1px solid #cbd5e1;
		background: #fff;
		color: #334155;
		cursor: pointer;
	}

	.draw-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	@media (max-width: 768px) {
		.preview-map {
			height: 240px;
		}

		.preview-map.compact {
			height: 160px;
		}

		.preview-banner {
			padding: 10px 12px;
		}

		.preview-title {
			font-size: 15px;
		}

		.preview-desc {
			font-size: 12px;
		}
	}

	.preview-legend {
		display: flex;
		flex-wrap: wrap;
		gap: 14px;
		font-size: 12px;
		color: #475569;
	}

	.leg-item {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.swatch {
		width: 18px;
		height: 4px;
		border-radius: 2px;
		display: inline-block;
	}

	.swatch.context {
		background: #94a3b8;
	}

	.swatch.blocked {
		background: #dc2626;
		height: 6px;
	}

	.swatch.area {
		width: 14px;
		height: 14px;
		border-radius: 3px;
		background: rgba(239, 68, 68, 0.35);
		border: 1px solid #dc2626;
	}

	.swatch.open {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: #16a34a;
	}

	:global(.preview-vertex-handle) {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: #dc2626;
		border: 3px solid #fff;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
		cursor: grab;
		pointer-events: auto;
	}

	:global(.preview-vertex-handle:active) {
		cursor: grabbing;
		transform: scale(1.15);
	}

	:global(.preview-blocked-door),
	:global(.preview-alt-door) {
		font-size: 10px;
		font-weight: 800;
		letter-spacing: 0.04em;
		padding: 4px 8px;
		border-radius: 6px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
		white-space: nowrap;
	}

	:global(.preview-blocked-door) {
		background: #dc2626;
		color: #fff;
	}

	:global(.preview-alt-door) {
		background: #16a34a;
		color: #fff;
	}
</style>
