<script>
	import { onMount, onDestroy, createEventDispatcher } from 'svelte';
	import { browser } from '$app/environment';
	import maplibregl from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import * as THREE from 'three';
	import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
	import FloorPlan from './FloorPlan.svelte';
	import { findIndoorRoute, FLOOR_ROOMS, ROOM_COORDS } from '$lib/indoor-data.js';
	import {
		MAIN_ENTRANCES,
		MULTI_ENTRANCES,
		resolveMainEntrance,
		resolveFeatureDestination,
		resolveBestEntrance,
		getMultiEntrances
	} from '$lib/main-entrances.js';
	import { findOutdoorRoute, findOutdoorRouteAlternatives, findOutdoorRouteDetail, keyForCoord } from '$lib/outdoor-routing.js';
	import { OUTDOOR_WALKWAYS } from '$lib/outdoor-walkways-data.js';
	import { resolveActiveBlocks, getEntranceById, getBlockPreview, getPlaceById, isDestinationBlockedByPlaces } from '$lib/route-blocks-catalog.js';
	import { circlePolygon } from '$lib/route-block-geometry.js';
	import { trackRouteTrip, createRouteTripId } from '$lib/analytics-client.js';
	import { getEventCoords, getEventVenueName } from '$lib/event-utils.js';

	const dispatch = createEventDispatcher();

	const GOOGLE_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
	const GOOGLE_3D_ENABLED = GOOGLE_API_KEY && GOOGLE_API_KEY !== 'YOUR_GOOGLE_MAPS_API_KEY';

	let google3D = null;
	let googleTilesLoaded = false;

	const CONFIG = {
		MAX_ZOOM: 20,
		MIN_ZOOM: 14.8,
		DEFAULT_PITCH: 60,
		ANIMATION_DURATION: 2200,
		OLA_MAPS_API_KEY: import.meta.env.VITE_OLA_MAPS_API_KEY,
		ROUTE_CACHE_TTL_MS: 1000 * 60 * 60 * 24 * 7
	};

	const CAMPUS_BOUNDS = {
		west: 77.4335,
		east: 77.4455,
		south: 12.8545,
		north: 12.866
	};

	const MAP_BOUNDS = [
		[77.4335, 12.8545],
		[77.4455, 12.866]
	];

	const ROUTE_CACHE_PREFIX = 'caps-route-v12:';

	const OLA_STYLE =
		'https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json';
	const DEFAULT_MODEL_URL = '/models/campus-default.glb';
	const MODEL_REGISTRY = {
		'Block 1': '/models/main-block.glb',
		'Block 3': '/models/library-auditorium.glb',
		'Block 4': '/models/student-center.glb',
		'Block 5': '/models/innovation-hub.glb',
		'Block 6': '/models/engineering-block.glb',
		'Open Auditorium': '/models/open-auditorium.glb'
	};
	const MODEL_SCALES = {
		'Block 1': 0.28,
		'Block 3': 0.26,
		'Block 4': 0.24,
		'Block 5': 0.24,
		'Block 6': 0.25,
		'Open Auditorium': 0.22
	};
	const BUILDING_HEIGHTS = {
		'Block 1': 74,
		'Block 3': 66,
		'Block 4': 60,
		'Block 5': 56,
		'Block 6': 62,
		'Open Auditorium': 40
	};
	const BUILDING_COLORS = {
		'Block 1': '#2563eb',
		'Block 3': '#4f46e5',
		'Block 4': '#059669',
		'Block 5': '#7c3aed',
		'Block 6': '#0891b2',
		'Open Auditorium': '#dc2626'
	};

	const DIRECTIONS_ENDPOINT = 'https://api.olamaps.io/routing/v1/directions';

	// ─── Exact surveyed campus paths (all in [longitude, latitude] GeoJSON order) ────

	// The full indoor corridor running right-to-left along Blocks 1 → 2 → 3 → 4.
	// ONLY use this when the walker is already on that corridor (block-to-block indoors).
	// Never use it as the approach path from outside campus places (Devdan, Architecture, etc.).
	const CAMPUS_WALKWAY_CORRIDOR = [
		[77.43809748120074, 12.862997098424142], // Block 1
		[77.43819739350108, 12.862987292549626], // Block 2
		[77.43843500039723, 12.862924159332303], // Block 2 exit
		[77.43870685839771, 12.862824168515363], // Block 3
		[77.43903555943622, 12.862557927710295] // Block 4 entry
	];

	// The unmapped parallel shortcut from Block 4 entry down to the road entry.
	// This segment physically exists but is missing from Ola Maps' road network.
	const UNMAPPED_ROAD_B3_B4 = [
		[77.43903555943622, 12.862557927710295], // Block 4 entry  (top of unmapped link)
		[77.4390009593243, 12.862190490837941] // Parallel entry from Block 3 / road entry
	];

	// Outdoor walkway routing lives in $lib/outdoor-routing.js (shared with unit tests).

	let map;
	let userMarker = null;
	let userHeadingConeEl = null;
	let destinationMarker = null;
	let eventMarker = null;
	let watchId = null;
	let gpsRetryCount = 0;
	let orientationHandler = null;
	let mapCanvasContainer = null;
	let routeDashAnimId = null;
	let arrivalPulseTimeout = null;
	export let isNavigating = false;
	export let showRecenterBtn = false;
	export let isManualLocation = false;
	export let distanceRemaining = null;
	export let etaMinutes = null;
	export let nextInstruction = '';
	export let showNavOverlay = false;
	export let gpsAccuracy = null;
	export let routeBlockNotice = '';
	export let campusBlockSummaries = [];
	/** Show Google-style route picker sheet until user confirms a route. */
	export let routePickerOpen = false;

	const useClassicMode =
		typeof window !== 'undefined' ? localStorage.getItem('cn_classic_mode') === 'true' : false;

	let currentHeading = 0;
	let hasRealHeading = false;
	let navInterval;
	let currentDestination = null;
	let currentDestinationName = '';
	let progressPercent = 0;
	let threeScene = null;
	let threeCamera = null;
	let threeRenderer = null;
	let threeCustomLayer = null;
	let threeModelCache = new Map();
	let eventBanners = [];
	/** @type {maplibregl.Popup | null} */
	let activeEventListPopup = null;
	let activeRouteCoords = [];
	/** @type {{ coordinates: number[][], meters: number, etaMinutes: number, label: string, classesUsed?: string[] }[]} */
	let routeAlternatives = [];
	let selectedRouteIndex = 0;
	let routeSelectPulse = false;
	let routeSelectPulseTimer = null;
	let activeTripId = '';
	let tripStartLogged = false;
	let tripCompleted = false;
	/** @type {{ blockedWalkwayIndices: number[], blockedEntranceIds: string[], blockedPlaces: string[] }} */
	let routeBlockState = {
		blockedWalkwayIndices: [],
		blockedEdgeKeys: [],
		blockedSegments: [],
		blockedEntranceIds: [],
		blockedPlaces: [],
		customGeometries: []
	};
	let routeBlocksLoaded = false;
	/** @type {Array<{ id?: string, type: string, targetId: string, label?: string, reason?: string, active?: boolean, until?: string|null }>} */
	let activeRouteBlocksList = [];

	$: if (map && map.getStyle && map.getStyle()) {
		try {
			if (map.getLayer('campus-3d-models')) {
				map.setLayoutProperty('campus-3d-models', 'visibility', isNavigating ? 'none' : 'visible');
			}
			const style = map.getStyle();
			if (style && style.layers) {
				for (const layer of style.layers) {
					if (layer.type === 'fill-extrusion') {
						map.setLayoutProperty(layer.id, 'visibility', isNavigating ? 'none' : 'visible');
					}
				}
			}
		} catch (e) {
			// Ignore if style layer is not loaded yet
		}
	}

	$: if (userMarker) {
		const el = userMarker.getElement();
		if (el) {
			if (isNavigating) {
				el.classList.add('navigating');
			} else {
				el.classList.remove('navigating');
			}
			applyHeadingRotation();
		}
	}

	$: if (map && map.getStyle && map.getStyle()) {
		if (isNavigating && userMarker && activeRouteCoords && activeRouteCoords.length > 0) {
			try {
				const userPos = userMarker.getLngLat().toArray();
				const startPt = activeRouteCoords[0];
				const dist = getDistance(userPos, startPt);

				if (dist > 3) {
					const connectorGeojson = {
						type: 'Feature',
						properties: {},
						geometry: {
							type: 'LineString',
							coordinates: [userPos, startPt]
						}
					};

					if (map.getSource('route-connector')) {
						map.getSource('route-connector').setData(connectorGeojson);
					} else {
						map.addSource('route-connector', {
							type: 'geojson',
							data: connectorGeojson
						});
						map.addLayer({
							id: 'route-connector',
							type: 'line',
							source: 'route-connector',
							layout: {
								'line-join': 'round',
								'line-cap': 'round'
							},
							paint: {
								'line-color': '#475569',
								'line-width': 4,
								'line-dasharray': [1.5, 2],
								'line-opacity': 0.75
							}
						});
					}
				} else {
					clearRouteConnector();
				}
			} catch (e) {
				// Style/layer loading error
			}
		} else {
			clearRouteConnector();
		}
	}

	// Indoor navigation state
	let showFloorPlan = false;
	let indoorBuilding = 'Block 1';
	let indoorFloor = 'Ground Floor';

	const BUILDING_ROAD_CENTERS = {
		'Block 1': [77.43809748120074, 12.862997098424142],
		'Block 2': [77.43819739350108, 12.862987292549626],
		'Block 3': [77.43870685839771, 12.862824168515363],
		'Block 4': [77.43903555943622, 12.862557927710295],
		'Open Auditorium': [77.438488, 12.862438]
	};

	/** Outdoor front approaches — used when arriving from outside the indoor corridor. */
	const BUILDING_OUTDOOR_ENTRANCES = {
		'Block 1': [77.43794, 12.86270],
		'Block 2': [77.43819739350108, 12.862987292549626],
		'Block 3': [77.438869, 12.862155],
		// Default main-road entrance; navigateTo picks Block-3-side vs main-road by outdoor path
		'Block 4': [77.43909279950724, 12.862144807509239],
		'Open Auditorium': [77.438488, 12.862438]
	};

	function resolveBuildingCenter(coords, name = '') {
		const lower = (name || '').toLowerCase();
		// Only remap when the destination is clearly that block — never bare room names
		// like "Library" / "Seminar Hall" (those exist under multiple blocks).
		if (/\bblock\s*1\b/.test(lower)) return BUILDING_ROAD_CENTERS['Block 1'];
		if (/\bblock\s*2\b/.test(lower)) return BUILDING_ROAD_CENTERS['Block 2'];
		if (
			/\bblock\s*3\b/.test(lower) ||
			/\bcaps\b/.test(lower) ||
			/\bhealth\b/.test(lower) ||
			/\belectric\b/.test(lower)
		) {
			return BUILDING_ROAD_CENTERS['Block 3'];
		}
		if (/\bblock\s*4\b/.test(lower) || lower.includes('south canteen')) {
			return BUILDING_ROAD_CENTERS['Block 4'];
		}
		if (lower.includes('open auditorium')) return BUILDING_ROAD_CENTERS['Open Auditorium'];
		return coords;
	}

	function resolveOutdoorEntrance(coords, name = '') {
		const lower = (name || '').toLowerCase();
		if (/\bblock\s*1\b/.test(lower)) return BUILDING_OUTDOOR_ENTRANCES['Block 1'];
		if (/\bblock\s*2\b/.test(lower)) return BUILDING_OUTDOOR_ENTRANCES['Block 2'];
		if (
			/\bblock\s*3\b/.test(lower) ||
			/\bcaps\b/.test(lower) ||
			/\bhealth\b/.test(lower) ||
			/\belectric\b/.test(lower)
		) {
			return BUILDING_OUTDOOR_ENTRANCES['Block 3'];
		}
		if (/\bblock\s*4\b/.test(lower) || lower.includes('south canteen')) {
			return BUILDING_OUTDOOR_ENTRANCES['Block 4'];
		}
		if (lower.includes('open auditorium')) return BUILDING_OUTDOOR_ENTRANCES['Open Auditorium'];
		return coords;
	}

	/** Prefer the multi-door entrance with the shortest outdoor walkway path. */
	function getOutdoorRouteOptions() {
		const blockedCoordKeys = [];
		for (const id of routeBlockState.blockedEntranceIds || []) {
			const ent = getEntranceById(id);
			if (ent?.coords) blockedCoordKeys.push(keyForCoord(ent.coords));
		}
		return {
			blockedWalkwayIndices: routeBlockState.blockedWalkwayIndices || [],
			blockedEdgeKeys: routeBlockState.blockedEdgeKeys || [],
			blockedCoordKeys
		};
	}

	function isEntranceBlocked(place, entranceId) {
		const id = entranceId ? `entrance:${place}:${entranceId}` : `entrance:${place}`;
		if ((routeBlockState.blockedEntranceIds || []).includes(id)) return true;
		// Block 4 family shares door ids across Block 4 / Gym / South Canteen
		if (entranceId) {
			return (routeBlockState.blockedEntranceIds || []).some((bid) =>
				bid.endsWith(`:${entranceId}`)
			);
		}
		return (routeBlockState.blockedPlaces || []).some(
			(p) => normalizeKey(p) === normalizeKey(place)
		);
	}

	function normalizeKey(name) {
		return String(name || '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, ' ')
			.trim();
	}

	function isBlockCurrentlyActive(block, todayIso = new Date().toISOString().split('T')[0]) {
		if (block.active === false) return false;
		if (block.until && block.until < todayIso) return false;
		return true;
	}

	function refreshBlockUserNotice(navigatingNow = false) {
		if (!activeRouteBlocksList.length) {
			routeBlockNotice = '';
			campusBlockSummaries = [];
			return;
		}

		campusBlockSummaries = activeRouteBlocksList.map((block) => ({
			label: block.label || getBlockPreview(block.type, block.targetId)?.label || block.targetId,
			reason: block.reason || '',
			type: block.type
		}));

		const short = campusBlockSummaries
			.slice(0, 2)
			.map((item) => item.label)
			.join(', ');
		const extra =
			campusBlockSummaries.length > 2 ? ` +${campusBlockSummaries.length - 2} more` : '';

		routeBlockNotice = navigatingNow
			? `Route adjusted — ${short}${extra} blocked on campus`
			: `${campusBlockSummaries.length} path${campusBlockSummaries.length === 1 ? '' : 's'} blocked: ${short}${extra}`;
	}

	function syncBlockedLayersOnMap() {
		if (!map || !map.getStyle || !map.getStyle()) return;

		const features = [];
		for (const idx of routeBlockState.blockedWalkwayIndices || []) {
			const line = OUTDOOR_WALKWAYS[idx];
			if (!line || line.length < 2) continue;
			features.push({
				type: 'Feature',
				properties: { kind: 'road' },
				geometry: { type: 'LineString', coordinates: line }
			});
		}
		for (const seg of routeBlockState.blockedSegments || []) {
			if (!seg || seg.length < 2) continue;
			features.push({
				type: 'Feature',
				properties: { kind: 'partial' },
				geometry: { type: 'LineString', coordinates: seg }
			});
		}
		for (const id of routeBlockState.blockedEntranceIds || []) {
			const ent = getEntranceById(id);
			if (!ent?.coords) continue;
			features.push({
				type: 'Feature',
				properties: { kind: 'entrance' },
				geometry: { type: 'Point', coordinates: ent.coords }
			});
		}
		for (const g of routeBlockState.customGeometries || []) {
			if (g.kind === 'custom' && g.point) {
				const circle = circlePolygon(g.point, g.radiusMeters || 25);
				if (circle) {
					features.push({
						type: 'Feature',
						properties: { kind: 'custom-zone' },
						geometry: { type: 'Polygon', coordinates: [circle] }
					});
				}
				features.push({
					type: 'Feature',
					properties: { kind: 'custom' },
					geometry: { type: 'Point', coordinates: g.point }
				});
			} else if (g.kind === 'area' && g.ring) {
				features.push({
					type: 'Feature',
					properties: { kind: 'area' },
					geometry: { type: 'Polygon', coordinates: [g.ring] }
				});
			}
		}

		const data = { type: 'FeatureCollection', features };
		if (map.getSource('campus-blocked')) {
			map.getSource('campus-blocked').setData(data);
			return;
		}

		map.addSource('campus-blocked', { type: 'geojson', data });
		map.addLayer({
			id: 'campus-blocked-fill',
			type: 'fill',
			source: 'campus-blocked',
			filter: ['==', ['geometry-type'], 'Polygon'],
			paint: {
				'fill-color': '#ef4444',
				'fill-opacity': 0.2
			}
		});
		map.addLayer({
			id: 'campus-blocked-outline',
			type: 'line',
			source: 'campus-blocked',
			filter: ['==', ['geometry-type'], 'Polygon'],
			paint: {
				'line-color': '#dc2626',
				'line-width': 2,
				'line-opacity': 0.85
			}
		});
		map.addLayer({
			id: 'campus-blocked-glow',
			type: 'line',
			source: 'campus-blocked',
			filter: ['==', ['geometry-type'], 'LineString'],
			paint: {
				'line-color': '#ef4444',
				'line-width': 8,
				'line-opacity': 0.35,
				'line-blur': 1
			}
		});
		map.addLayer({
			id: 'campus-blocked-line',
			type: 'line',
			source: 'campus-blocked',
			filter: ['==', ['geometry-type'], 'LineString'],
			paint: {
				'line-color': '#dc2626',
				'line-width': 4,
				'line-opacity': 0.92,
				'line-dasharray': [2, 1.5]
			}
		});
		map.addLayer({
			id: 'campus-blocked-point',
			type: 'circle',
			source: 'campus-blocked',
			filter: ['==', ['geometry-type'], 'Point'],
			paint: {
				'circle-radius': 7,
				'circle-color': '#dc2626',
				'circle-stroke-width': 2,
				'circle-stroke-color': '#ffffff'
			}
		});
	}

	function pickEntranceByOutdoorPath(locationName, fromCoords, fallback) {
		const multi = getMultiEntrances(locationName);
		if (!multi || !fromCoords) {
			return resolveBestEntrance(locationName, fromCoords, fallback);
		}

		// Prefer main-road door unless already near Block-3-side / indoor spine.
		const side = multi.find((e) => e.id === 'block3-side');
		const mainRoad = multi.find((e) => e.id === 'main-road');
		if (side && getDistance(fromCoords, side.coords) <= 45) {
			if (!isEntranceBlocked(locationName, side.id)) return [...side.coords];
		}
		if (mainRoad && !isEntranceBlocked(locationName, mainRoad.id)) {
			return [...mainRoad.coords];
		}

		const opts = getOutdoorRouteOptions();
		let best = null;
		let bestCost = Infinity;
		for (const entrance of multi) {
			if (isEntranceBlocked(locationName, entrance.id)) continue;
			const detail = findOutdoorRouteDetail(fromCoords, entrance.coords, opts);
			if (!detail) continue;
			if (detail.cost < bestCost) {
				bestCost = detail.cost;
				best = entrance.coords;
			}
		}
		if (best) return [...best];
		const main = resolveMainEntrance(locationName, fallback);
		if (main && !opts.blockedCoordKeys.includes(keyForCoord(main))) return main;
		return resolveBestEntrance(locationName, fromCoords, fallback);
	}

	export function navigateTo(targetCoords, locationName = 'Destination') {
		if (!map) return;

		if (isDestinationBlockedByPlaces(locationName, routeBlockState.blockedPlaces || [])) {
			const placeBlock = activeRouteBlocksList.find((b) => {
				if (b.type !== 'place') return false;
				const place = getPlaceById(b.targetId);
				return place && isDestinationBlockedByPlaces(locationName, [place.place]);
			});
			const reason = placeBlock?.reason ? `\n\nReason: ${placeBlock.reason}` : '';
			alert(`${locationName} is currently closed to navigation.${reason}`);
			return;
		}

		const userPos = userMarker ? [userMarker.getLngLat().lng, userMarker.getLngLat().lat] : null;
		const pinned =
			pickEntranceByOutdoorPath(locationName, userPos, targetCoords) ||
			resolveMainEntrance(locationName, targetCoords) ||
			targetCoords;
		const onIndoorCorridor =
			userPos && getClosestCorridorPoint(userPos, CAMPUS_WALKWAY_CORRIDOR).dist < 45;
		// Outside → outdoor entrances (Block 4: Block-3-side vs main-road via path length).
		// Already on indoor corridor → keep corridor centers (Block 4 → Block-3-side door).
		const effectiveCoords = onIndoorCorridor
			? resolveBuildingCenter(pinned, locationName)
			: /\bblock\s*4\b/.test((locationName || '').toLowerCase()) ||
				  /south canteen|^gym$/i.test((locationName || '').trim())
				? pinned
				: resolveOutdoorEntrance(pinned, locationName);
		currentDestinationName = locationName;
		if (activeTripId && !tripCompleted) {
			trackRouteTrip({ tripId: activeTripId, event: 'cancel' });
		}
		activeTripId = createRouteTripId();
		tripStartLogged = false;
		tripCompleted = false;
		routePickerOpen = false;
		selectedRouteIndex = 0;
		startNavigation(locationName);

		if (destinationMarker) destinationMarker.remove();
		destinationMarker = new maplibregl.Marker({ color: '#22c55e' })
			.setLngLat(effectiveCoords)
			.addTo(map);

		if (userMarker) {
			currentDestination = effectiveCoords;
			const userPos = userMarker.getLngLat();
			const userCoords = [userPos.lng, userPos.lat];

			if (!isInsideCampus(userCoords)) {
				openExternalMaps(effectiveCoords, locationName);
				stopNavigation();
				return;
			}

			map.flyTo({
				center: userCoords,
				zoom: 19,
				pitch: 60,
				bearing: currentHeading || 0,
				speed: 1.5,
				curve: 1
			});

			getRoute(userCoords, effectiveCoords, false, locationName);
		} else {
			if (!navigator.geolocation) {
				alert('Your device does not support GPS.');
				stopNavigation();
				return;
			}
			navigator.geolocation.getCurrentPosition(
				(pos) => {
					const userCoords = [pos.coords.longitude, pos.coords.latitude];
					if (!isInsideCampus(userCoords)) {
						openExternalMaps(effectiveCoords, locationName);
						stopNavigation();
						return;
					}
					map.flyTo({ center: userCoords, zoom: 19 });
					getRoute(userCoords, effectiveCoords, false, locationName);
				},
				(err) => {
					console.warn('GPS getCurrentPosition error:', err.message);
					alert(
						'Unable to get your GPS location. Please make sure location is enabled and try again.'
					);
					stopNavigation();
				},
				{ enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
			);
		}
	}

	export function focusOnLocation(targetCoords, locationName = 'Location') {
		if (!map) return;

		map.flyTo({
			center: targetCoords,
			zoom: 19.5,
			pitch: 70,
			bearing: 0,
			speed: 1.2,
			curve: 1.42
		});

		const popup = new maplibregl.Popup({ offset: 25 })
			.setLngLat(targetCoords)
			.setHTML(
				`<b>${locationName}</b><br><button id="btn-go-search" class="popup-btn">Go Here</button>`
			)
			.addTo(map);

		setTimeout(() => {
			const btn = document.getElementById('btn-go-search');
			if (btn) btn.onclick = () => navigateTo(targetCoords, locationName);
		}, 50);
	}

	export function focusOnEvent(targetCoords, locationName, eventTitle) {
		if (!map) return;

		if (eventMarker) {
			eventMarker.remove();
			eventMarker = null;
		}

		map.flyTo({
			center: targetCoords,
			zoom: 19.5,
			pitch: 70,
			bearing: 0,
			speed: 1.2,
			curve: 1.42
		});

		const popup = new maplibregl.Popup({ offset: 25 }).setHTML(
			`<b>${eventTitle}</b><br><span style="font-size: 12px; color: var(--text-muted);">📍 ${locationName}</span><br><button id="btn-go-event" class="popup-btn">Go Here</button>`
		);

		eventMarker = new maplibregl.Marker({ color: '#6366f1' })
			.setLngLat(targetCoords)
			.setPopup(popup)
			.addTo(map);

		eventMarker.togglePopup();

		setTimeout(() => {
			const btn = document.getElementById('btn-go-event');
			if (btn) {
				btn.onclick = () => {
					navigateTo(targetCoords, locationName);
				};
			}
		}, 50);
	}

	onMount(async () => {
		if (!browser) return;

		const apiKey = CONFIG.OLA_MAPS_API_KEY;
		if (useClassicMode && (!apiKey || apiKey === 'your_ola_maps_api_key_here')) {
			console.error('Ola Maps API Key is missing for Classic Mode.');
			alert(
				'Ola Maps API Key Missing!\n\nPlease set VITE_OLA_MAPS_API_KEY in your .env file to run Classic Mode.\nGet a key at https://cloud.olakrutrim.com -> Credentials'
			);
			return;
		}

		map = new maplibregl.Map({
			container: 'map',
			style: OLA_STYLE,
			center: [77.4395, 12.8622],
			zoom: 18,
			maxZoom: CONFIG.MAX_ZOOM,
			minZoom: CONFIG.MIN_ZOOM,
			pitch: CONFIG.DEFAULT_PITCH,
			bearing: 0,
			scrollZoom: false,
			maxBounds: MAP_BOUNDS,
			transformRequest: (url) => {
				if (url.startsWith('https://api.olamaps.io')) {
					if (useClassicMode) {
						const separator = url.includes('?') ? '&' : '?';
						return { url: `${url}${separator}api_key=${apiKey}` };
					}
					const cleanUrl = url.replace(/[?&]api_key=[^&]+/, '');
					const origin =
						typeof self !== 'undefined' && self.location
							? self.location.origin
							: typeof window !== 'undefined'
								? window.location.origin
								: '';
					const absoluteUrl = new URL(
						`/api/ola-proxy?url=${encodeURIComponent(cleanUrl)}`,
						origin
					).toString();
					return {
						url: absoluteUrl
					};
				}
				return { url };
			}
		});

		mapCanvasContainer = map.getCanvasContainer();
		mapCanvasContainer.addEventListener('wheel', handleControlledWheel, { passive: false });

		map.on('load', () => {
			loadCampusLayers();
			startLiveTracking();
			// Non-blocking parallel fetches — map stays interactive while these resolve
			Promise.all([loadEventBanners(), loadRouteBlocks()]).catch(() => {});

			if (GOOGLE_3D_ENABLED) {
				map.once('idle', async () => {
					if (threeScene) {
						await initGoogleTiles(threeScene);
						googleTilesLoaded = true;
					}
				});
			}

			dispatch('ready');
		});

		map.easeTo({
			pitch: CONFIG.DEFAULT_PITCH,
			bearing: 0,
			duration: CONFIG.ANIMATION_DURATION
		});

		map.on('dragstart', handleUserInteraction);
		map.on('zoomstart', handleUserInteraction);
		map.on('pitchstart', handleUserInteraction);

		map.on('rotate', applyHeadingRotation);
	});

	onDestroy(() => {
		if (watchId) navigator.geolocation.clearWatch(watchId);
		if (navInterval) clearInterval(navInterval);
		if (orientationHandler) {
			window.removeEventListener('deviceorientation', orientationHandler, true);
			orientationHandler = null;
		}
		stopRouteDashAnimation();
		if (arrivalPulseTimeout) clearTimeout(arrivalPulseTimeout);
		if (google3D) {
			google3D.destroy(threeScene);
			google3D = null;
		}
		if (mapCanvasContainer) {
			mapCanvasContainer.removeEventListener('wheel', handleControlledWheel);
		}
		if (map) map.remove();
		eventBanners.forEach((m) => m.remove());
		eventBanners = [];
	});

	function handleUserInteraction(e) {
		if (e && e.originalEvent && !isManualLocation) {
			isManualLocation = true;
			showRecenterBtn = true;
		}
	}

	export function startNavigation(locationName = 'Destination') {
		if (!map) return;
		isNavigating = true;
		showRecenterBtn = false;
		// EventsSidebar trip sheet owns nav UI — avoid a second overlay on the map
		showNavOverlay = false;
		refreshBlockUserNotice(true);
		setEventBannersVisible(false);
		closeAllMapPopups();

		dispatch('navigationStart', { name: locationName });

		startRouteDashAnimation();

		if (navInterval) clearInterval(navInterval);

		navInterval = setInterval(() => {
			if (isNavigating && userMarker && currentDestination) {
				const userPos = userMarker.getLngLat().toArray();
				if (isInsideCampus(userPos)) {
					getRoute(userPos, currentDestination, false, currentDestinationName);
				}
			}
		}, 30000);
	}

	export function enterIndoorMode(building = 'Block 1') {
		indoorBuilding = building;
		showFloorPlan = true;
		indoorFloor = 'Ground Floor';
	}

	export function exitIndoorMode() {
		showFloorPlan = false;
		indoorBuilding = '';
		indoorFloor = 'Ground Floor';
	}

	export function stopNavigation() {
		if (activeTripId && !tripCompleted) {
			trackRouteTrip({ tripId: activeTripId, event: 'cancel' });
		}
		activeTripId = '';
		tripStartLogged = false;
		tripCompleted = false;

		isNavigating = false;
		showRecenterBtn = true;
		showNavOverlay = false;
		refreshBlockUserNotice(false);

		dispatch('navigationEnd');

		if (navInterval) {
			clearInterval(navInterval);
			navInterval = null;
		}

		stopRouteDashAnimation();

		distanceRemaining = null;
		etaMinutes = null;
		nextInstruction = '';

		if (destinationMarker) {
			destinationMarker.remove();
			destinationMarker = null;
		}

		if (map && map.getSource('route')) {
			map.getSource('route').setData({
				type: 'Feature',
				properties: {},
				geometry: {
					type: 'LineString',
					coordinates: []
				}
			});
		}
		clearAltRouteLayers();
		activeRouteCoords = [];
		routeAlternatives = [];
		selectedRouteIndex = 0;
		routePickerOpen = false;
		clearRouteConnector();
		setEventBannersVisible(true);
	}

	function closeAllMapPopups() {
		const popups = document.getElementsByClassName('maplibregl-popup');
		while (popups.length) {
			popups[0].remove();
		}
		activeEventListPopup = null;
	}

	function formatBannerEventDate(dateStr) {
		if (!dateStr) return '';
		try {
			const [year, month, day] = String(dateStr).split('-').map(Number);
			const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
			return `${day} ${months[month - 1] || ''}`.trim();
		} catch {
			return String(dateStr);
		}
	}

	function escapeHtml(value) {
		return String(value ?? '')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;');
	}

	/** Pick popup anchor so the panel opens away from the nearest screen edges. */
	function pickEventListAnchor(lngLat) {
		if (!map) return 'bottom';
		const p = map.project(lngLat);
		const canvas = map.getCanvas();
		const w = canvas.clientWidth || 1;
		const h = canvas.clientHeight || 1;
		const nearTop = p.y < h * 0.36;
		const nearLeft = p.x < w * 0.28;
		const nearRight = p.x > w * 0.72;
		const v = nearTop ? 'top' : 'bottom';
		if (nearLeft) return `${v}-left`;
		if (nearRight) return `${v}-right`;
		return v;
	}

	/** Pan the map so the open event-list popup stays inside the map viewport. */
	function keepEventListPopupOnScreen() {
		if (!map) return;
		const wrap = document.querySelector('.event-list-popup-wrap');
		if (!wrap) return;
		const rect = wrap.getBoundingClientRect();
		const mapRect = map.getContainer().getBoundingClientRect();
		const pad = 14;
		let dx = 0;
		let dy = 0;
		if (rect.left < mapRect.left + pad) dx = mapRect.left + pad - rect.left;
		if (rect.right > mapRect.right - pad) dx = mapRect.right - pad - rect.right;
		if (rect.top < mapRect.top + pad) dy = mapRect.top + pad - rect.top;
		if (rect.bottom > mapRect.bottom - pad) dy = mapRect.bottom - pad - rect.bottom;
		if (dx !== 0 || dy !== 0) {
			// Popup is geo-anchored: pan map opposite to the overflow so it slides into view
			map.panBy([-dx, -dy], { duration: 260 });
		}
	}

	/** Show every event at this pin; each row can start directions. */
	function openEventListPopup(coords, locationName, groupEvents) {
		if (!map || !coords || !groupEvents?.length) return;

		if (activeEventListPopup) {
			activeEventListPopup.remove();
			activeEventListPopup = null;
		}

		const place = locationName || 'Events here';
		const rows = groupEvents
			.map((ev, i) => {
				const title = escapeHtml(ev.title || 'Event');
				const meta = escapeHtml(
					[formatBannerEventDate(ev.date), getEventVenueName(ev)].filter(Boolean).join(' · ')
				);
				const domain = escapeHtml(ev.domain || '📅');
				return `
					<button type="button" class="event-list-item" data-event-idx="${i}">
						<span class="event-list-domain">${domain}</span>
						<span class="event-list-copy">
							<span class="event-list-title">${title}</span>
							<span class="event-list-meta">${meta}</span>
						</span>
						<span class="event-list-go">Go</span>
					</button>
				`;
			})
			.join('');

		const html = `
			<div class="event-list-popup">
				<div class="event-list-head">
					<strong>${escapeHtml(place)}</strong>
					<span>${groupEvents.length} event${groupEvents.length === 1 ? '' : 's'}</span>
				</div>
				<div class="event-list-body">${rows}</div>
			</div>
		`;

		const anchor = pickEventListAnchor(coords);
		const offset =
			anchor.startsWith('top') ? 14 : anchor.startsWith('bottom') ? 16 : 14;
		const maxW = Math.min(300, Math.max(200, (map.getContainer().clientWidth || 320) - 28));

		activeEventListPopup = new maplibregl.Popup({
			offset,
			anchor,
			maxWidth: `${maxW}px`,
			className: 'event-list-popup-wrap',
			closeButton: true,
			closeOnClick: true,
			focusAfterOpen: false
		})
			.setLngLat(coords)
			.setHTML(html)
			.addTo(map);

		const bindRows = () => {
			const root = document.querySelector('.event-list-popup-wrap .event-list-popup');
			if (!root) return;
			root.querySelectorAll('[data-event-idx]').forEach((btn) => {
				btn.addEventListener('click', (e) => {
					e.preventDefault();
					e.stopPropagation();
					const idx = Number(btn.getAttribute('data-event-idx'));
					const ev = groupEvents[idx];
					if (!ev) return;
					const eventCoords = getEventCoords(ev) || coords;
					if (!eventCoords) return;
					activeEventListPopup?.remove();
					activeEventListPopup = null;
					dispatch('selectEvent', {
						coordinates: eventCoords,
						venue: getEventVenueName(ev) || locationName,
						title: ev.title || 'Event'
					});
				});
			});
			keepEventListPopupOnScreen();
			// Second pass after layout/scroll settles
			requestAnimationFrame(() => keepEventListPopupOnScreen());
		};

		activeEventListPopup.once('open', bindRows);
		setTimeout(bindRows, 40);
	}

	function setEventBannersVisible(visible) {
		for (const marker of eventBanners) {
			const el = marker?.getElement?.();
			if (el) el.style.display = visible ? '' : 'none';
		}
	}

	function bannerZoomTier(zoom) {
		if (zoom < 18) return 'event-banner-far';
		if (zoom < 19.2) return 'event-banner-mid';
		return 'event-banner-near';
	}

	function syncEventBannerScale() {
		if (!map) return;
		const tier = bannerZoomTier(map.getZoom());
		for (const marker of eventBanners) {
			const el = marker?.getElement?.();
			if (!el) continue;
			el.classList.remove('event-banner-far', 'event-banner-mid', 'event-banner-near');
			el.classList.add(tier);
		}
	}

	export function handleRecenter() {
		isManualLocation = false;
		showRecenterBtn = false;

		if (userMarker) {
			const pos = userMarker.getLngLat();
			const currentZoom = map.getZoom();
			map.flyTo({
				center: pos,
				zoom: Math.max(currentZoom, isNavigating ? 19 : 19.5),
				pitch: isNavigating ? 60 : 65,
				bearing: isNavigating ? currentHeading || 0 : 0,
				speed: 1.2,
				curve: 1.42
			});
		} else {
			alert('Waiting for GPS location...');
		}
	}

	function startLiveTracking() {
		if (!navigator.geolocation) return;

		if (!map.getSource('user-accuracy')) {
			map.addSource('user-accuracy', {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: [] }
			});
			map.addLayer({
				id: 'user-accuracy-fill',
				type: 'fill',
				source: 'user-accuracy',
				paint: {
					'fill-color': '#3b82f6',
					'fill-opacity': 0.12
				}
			});
		}

		function onPosition(pos) {
			gpsRetryCount = 0;
			const lng = pos.coords.longitude;
			const lat = pos.coords.latitude;
			const heading = pos.coords.heading;
			const accuracy = pos.coords.accuracy;

			const userPos = [lng, lat];
			gpsAccuracy = accuracy ?? null;

			if (heading !== null && !Number.isNaN(heading)) {
				currentHeading = heading;
				hasRealHeading = true;
				applyHeadingRotation();
			}

			if (!userMarker) {
				const el = document.createElement('div');
				el.className = 'user-marker-wrap';
				const cone = document.createElement('div');
				cone.className = 'user-heading-cone';
				el.appendChild(cone);
				const dot = document.createElement('div');
				dot.className = 'user-marker-glow';
				el.appendChild(dot);

				userHeadingConeEl = cone;

				userMarker = new maplibregl.Marker({ element: el, draggable: true })
					.setLngLat(userPos)
					.addTo(map);

				userMarker.on('dragstart', () => {
					isManualLocation = true;
					showRecenterBtn = true;
				});
				userMarker.on('dragend', () => {
					isManualLocation = true;
					showRecenterBtn = true;
				});

				startOrientationTracking();

				dispatch('gps-acquired', { accuracy });
			} else {
				userMarker.setLngLat(userPos);
			}

			if (isManualLocation) {
				const source = map.getSource('user-accuracy');
				if (source) source.setData({ type: 'FeatureCollection', features: [] });
			} else if (accuracy) {
				const circleFeature = createGeoJSONCircle([lng, lat], accuracy / 1000);
				const source = map.getSource('user-accuracy');
				if (source) {
					source.setData({
						type: 'FeatureCollection',
						features: [circleFeature]
					});
				}
			}

			if (isNavigating) {
				if (!isManualLocation) {
					map.easeTo({
						center: userPos,
						pitch: 60,
						zoom: Math.max(map.getZoom(), 19),
						bearing: currentHeading || heading || 0,
						duration: 1000,
						easing: (t) => t
					});
				}

				if (currentDestination) {
					const directDist = getDistance(userPos, currentDestination);
					const pathDist = getPathDistanceRemaining(userPos, activeRouteCoords, currentDestination);

					distanceRemaining = Math.round(pathDist);
					etaMinutes = Math.max(1, Math.round(pathDist / 1.4 / 60));
					nextInstruction = buildDynamicInstruction(userPos, activeRouteCoords, currentDestination);
					dispatch('navProgress', {
						distanceRemaining,
						etaMinutes,
						nextInstruction
					});

					if (directDist < 15) {
						triggerArrivalCelebration(currentDestination);
						dispatch('arrival', { destinationName: currentDestinationName });
						if (activeTripId && !tripCompleted) {
							tripCompleted = true;
							trackRouteTrip({
								tripId: activeTripId,
								event: 'complete',
								selectedAltIndex,
								meters: distanceRemaining != null ? pathDist : undefined,
								etaMinutes
							});
						}
						stopNavigation();
					}
				}
			}
		}

		function onError(err) {
			console.warn('GPS Error:', err.message);
			gpsRetryCount++;
			if (err.code === 1) {
				dispatch('gps-error', {
					message:
						'Location permission denied. Please allow location access in your browser settings and reload.'
				});
			} else if (err.code === 2 || err.code === 3) {
				if (gpsRetryCount <= 3) {
					setTimeout(() => {
						navigator.geolocation.getCurrentPosition(onPosition, onError, {
							enableHighAccuracy: true,
							timeout: 15000,
							maximumAge: 5000
						});
					}, 3000);
				} else if (gpsRetryCount <= 5) {
					setTimeout(() => {
						navigator.geolocation.getCurrentPosition(onPosition, onError, {
							enableHighAccuracy: false,
							timeout: 20000,
							maximumAge: 10000
						});
					}, 5000);
				} else {
					dispatch('gps-error', {
						message:
							'Unable to get GPS position. Make sure location is enabled and you have a clear view of the sky.'
					});
				}
			}
		}

		watchId = navigator.geolocation.watchPosition(onPosition, onError, {
			enableHighAccuracy: true,
			maximumAge: 5000,
			timeout: 30000
		});
	}

	function getDistance(coord1, coord2) {
		const R = 6371000;
		const dLat = ((coord2[1] - coord1[1]) * Math.PI) / 180;
		const dLon = ((coord2[0] - coord1[0]) * Math.PI) / 180;
		const a =
			Math.sin(dLat / 2) * Math.sin(dLat / 2) +
			Math.cos((coord1[1] * Math.PI) / 180) *
				Math.cos((coord2[1] * Math.PI) / 180) *
				Math.sin(dLon / 2) *
				Math.sin(dLon / 2);
		const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
		return R * c;
	}

	function bearingBetween(from, to) {
		const φ1 = (from[1] * Math.PI) / 180;
		const φ2 = (to[1] * Math.PI) / 180;
		const λ1 = (from[0] * Math.PI) / 180;
		const λ2 = (to[0] * Math.PI) / 180;
		const y = Math.sin(λ2 - λ1) * Math.cos(φ2);
		const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(λ2 - λ1);
		return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
	}

	function getPathDistanceRemaining(userPos, pathCoords, dest) {
		if (!pathCoords || pathCoords.length === 0) return getDistance(userPos, dest);
		let minDist = Infinity;
		let closestIdx = 0;
		for (let i = 0; i < pathCoords.length; i++) {
			const d = getDistance(userPos, pathCoords[i]);
			if (d < minDist) {
				minDist = d;
				closestIdx = i;
			}
		}
		let distRemaining = minDist;
		for (let i = closestIdx; i < pathCoords.length - 1; i++) {
			distRemaining += getDistance(pathCoords[i], pathCoords[i + 1]);
		}
		return distRemaining;
	}

	function buildDynamicInstruction(userPos, pathCoords, dest) {
		if (!pathCoords || pathCoords.length < 2) return buildInstruction(userPos, dest);
		let minDist = Infinity;
		let closestIdx = 0;
		for (let i = 0; i < pathCoords.length; i++) {
			const d = getDistance(userPos, pathCoords[i]);
			if (d < minDist) {
				minDist = d;
				closestIdx = i;
			}
		}
		let targetIdx = closestIdx;
		let accumulatedDist = 0;
		for (let i = closestIdx; i < pathCoords.length - 1; i++) {
			accumulatedDist += getDistance(pathCoords[i], pathCoords[i + 1]);
			targetIdx = i + 1;
			if (accumulatedDist > 8) break;
		}
		return buildInstruction(userPos, pathCoords[targetIdx]);
	}

	function buildInstruction(userPos, dest) {
		const target = bearingBetween(userPos, dest);
		if (hasRealHeading) {
			let diff = ((target - currentHeading + 540) % 360) - 180;
			if (Math.abs(diff) < 20) return 'Continue straight';
			if (Math.abs(diff) > 150) return 'Turn around';
			if (diff > 0) return Math.abs(diff) > 60 ? 'Turn right' : 'Bear right';
			return Math.abs(diff) > 60 ? 'Turn left' : 'Bear left';
		}
		const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
		return `Head ${dirs[Math.round(target / 45) % 8]}`;
	}

	function getInstructionIcon(instruction) {
		if (!instruction) return '📍';
		const lower = instruction.toLowerCase();
		if (lower.includes('straight')) return '⬆️';
		if (lower.includes('right')) return lower.includes('bear') ? '↗️' : '➡️';
		if (lower.includes('left')) return lower.includes('bear') ? '↖️' : '⬅️';
		if (lower.includes('around')) return '🔄';
		if (lower.includes('head')) return '🧭';
		return '🚶';
	}

	function applyHeadingRotation() {
		if (!map) return;
		const heading = hasRealHeading ? currentHeading : map.getBearing();
		const angle = heading - map.getBearing();
		if (userHeadingConeEl) {
			userHeadingConeEl.style.transform = `translate(-50%, -100%) rotate(${angle}deg)`;
		}
		if (userMarker) {
			const glowEl = userMarker.getElement().querySelector('.user-marker-glow');
			if (glowEl) {
				if (isNavigating) {
					glowEl.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
				} else {
					glowEl.style.transform = `translate(-50%, -50%) rotate(0deg)`;
				}
			}
		}
	}

	function startOrientationTracking() {
		if (orientationHandler) return;
		const handler = (e) => {
			const heading =
				typeof e.webkitCompassHeading === 'number'
					? e.webkitCompassHeading
					: e.alpha != null
						? 360 - e.alpha
						: null;
			if (heading != null && !Number.isNaN(heading)) {
				currentHeading = heading;
				hasRealHeading = true;
				applyHeadingRotation();
			}
		};
		const attach = () => {
			if (typeof window !== 'undefined' && 'ondeviceorientationabsolute' in window) {
				window.addEventListener('deviceorientationabsolute', handler, true);
			} else {
				window.addEventListener('deviceorientation', handler, true);
			}
		};
		orientationHandler = handler;

		if (
			typeof DeviceOrientationEvent !== 'undefined' &&
			typeof DeviceOrientationEvent.requestPermission === 'function'
		) {
			const askOnce = () => {
				DeviceOrientationEvent.requestPermission()
					.then((state) => state === 'granted' && attach())
					.catch(() => {});
				window.removeEventListener('touchend', askOnce);
			};
			window.addEventListener('touchend', askOnce, { once: true });
		} else {
			attach();
		}
	}

	function triggerArrivalCelebration(dest) {
		if (navigator.vibrate) navigator.vibrate([100, 50, 100, 50, 200]);
		if (!map) return;

		if (!map.getSource('arrival-pulse')) {
			map.addSource('arrival-pulse', {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: [] }
			});
			map.addLayer({
				id: 'arrival-pulse-fill',
				type: 'circle',
				source: 'arrival-pulse',
				paint: {
					'circle-radius': 0,
					'circle-color': '#22c55e',
					'circle-opacity': 0.45,
					'circle-stroke-color': '#22c55e',
					'circle-stroke-width': 3,
					'circle-stroke-opacity': 0.9
				}
			});
		}
		map.getSource('arrival-pulse').setData({
			type: 'Feature',
			geometry: { type: 'Point', coordinates: dest }
		});

		let start = null;
		const step = (ts) => {
			if (!start) start = ts;
			const p = Math.min((ts - start) / 1400, 1);
			if (map.getLayer('arrival-pulse-fill')) {
				map.setPaintProperty('arrival-pulse-fill', 'circle-radius', 80 * p);
				map.setPaintProperty('arrival-pulse-fill', 'circle-opacity', 0.45 * (1 - p));
				map.setPaintProperty('arrival-pulse-fill', 'circle-stroke-opacity', 0.9 * (1 - p));
			}
			if (p < 1) requestAnimationFrame(step);
			else if (map.getSource('arrival-pulse')) {
				arrivalPulseTimeout = setTimeout(() => {
					map.getSource('arrival-pulse')?.setData({
						type: 'FeatureCollection',
						features: []
					});
				}, 200);
			}
		};
		requestAnimationFrame(step);
	}

	function startRouteDashAnimation() {
		if (routeDashAnimId) return;
		const dashSequence = [
			[0, 4, 3, 2],
			[0.5, 4, 3, 1.5],
			[1, 4, 3, 1],
			[1.5, 4, 3, 0.5],
			[2, 4, 3, 0],
			[2.5, 3.5, 3, 0],
			[3, 3, 3, 0],
			[3.5, 2.5, 3, 0.5]
		];
		let step = 0;
		let last = 0;
		const tick = (ts) => {
			if (ts - last > 55) {
				if (map && map.getLayer('route')) {
					map.setPaintProperty('route', 'line-dasharray', dashSequence[step]);
				}
				step = (step + 1) % dashSequence.length;
				last = ts;
			}
			if (isNavigating) {
				routeDashAnimId = requestAnimationFrame(tick);
			} else {
				routeDashAnimId = null;
			}
		};
		routeDashAnimId = requestAnimationFrame(tick);
	}

	function stopRouteDashAnimation() {
		if (routeDashAnimId) cancelAnimationFrame(routeDashAnimId);
		routeDashAnimId = null;
	}

	function handleControlledWheel(event) {
		if (!map) return;
		event.preventDefault();

		const zoomDirection = event.deltaY > 0 ? -1 : 1;
		const zoomStep = event.ctrlKey ? 0.18 : 0.28;
		const targetZoom = Math.max(
			CONFIG.MIN_ZOOM,
			Math.min(CONFIG.MAX_ZOOM, map.getZoom() + zoomDirection * zoomStep)
		);

		if (Math.abs(targetZoom - map.getZoom()) < 0.01) return;

		map.easeTo({
			zoom: targetZoom,
			center: map.getCenter(),
			duration: 90,
			easing: (t) => t
		});
	}

	function isInsideCampus(coords) {
		const [lng, lat] = coords;
		return (
			lng >= CAMPUS_BOUNDS.west &&
			lng <= CAMPUS_BOUNDS.east &&
			lat >= CAMPUS_BOUNDS.south &&
			lat <= CAMPUS_BOUNDS.north
		);
	}

	function openExternalMaps(targetCoords, locationName = 'Campus') {
		const [lng, lat] = targetCoords;
		const isAppleDevice = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
		const label = encodeURIComponent(locationName || 'Campus destination');
		const googleUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=walking`;
		const appleUrl = `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=w&q=${label}`;

		alert(
			`You are outside the campus.\n\nWe will open ${isAppleDevice ? 'Apple Maps' : 'Google Maps'} to guide you to ${locationName} first. Once you reach campus, reopen CAPS Navigator for precise walking directions inside campus.`
		);

		window.location.href = isAppleDevice ? appleUrl : googleUrl;
	}

	function createGeoJSONCircle(center, radiusInKm, points = 64) {
		const coords = { longitude: center[0], latitude: center[1] };
		const km = radiusInKm;
		const ret = [];
		const distanceX = km / (111.32 * Math.cos((coords.latitude * Math.PI) / 180));
		const distanceY = km / 110.574;

		let theta, x, y;
		for (let i = 0; i < points; i++) {
			theta = (i / points) * (2 * Math.PI);
			x = distanceX * Math.cos(theta);
			y = distanceY * Math.sin(theta);
			ret.push([coords.longitude + x, coords.latitude + y]);
		}
		ret.push(ret[0]);

		return {
			type: 'Feature',
			geometry: {
				type: 'Polygon',
				coordinates: [ret]
			}
		};
	}

	function loadCampusLayers() {
		map.addSource('campus', {
			type: 'geojson',
			data: '/map_main.geojson'
		});

		map.addLayer({
			id: 'campus-fill',
			type: 'fill',
			source: 'campus',
			filter: ['==', '$type', 'Polygon'],
			paint: {
				'fill-color': ['get', 'color'],
				'fill-opacity': 0.08
			}
		});

		map.addLayer({
			id: 'campus-buildings',
			type: 'fill-extrusion',
			source: 'campus',
			filter: ['==', '$type', 'Polygon'],
			paint: {
				'fill-extrusion-color': [
					'match',
					['get', 'name'],
					'Block 1',
					BUILDING_COLORS['Block 1'],
					'Block 3',
					BUILDING_COLORS['Block 3'],
					'Block 4',
					BUILDING_COLORS['Block 4'],
					'Block 5',
					BUILDING_COLORS['Block 5'],
					'Block 6',
					BUILDING_COLORS['Block 6'],
					'Open Auditorium',
					BUILDING_COLORS['Open Auditorium'],
					'#475569'
				],
				'fill-extrusion-height': [
					'match',
					['get', 'name'],
					'Block 1',
					BUILDING_HEIGHTS['Block 1'],
					'Block 3',
					BUILDING_HEIGHTS['Block 3'],
					'Block 4',
					BUILDING_HEIGHTS['Block 4'],
					'Block 5',
					BUILDING_HEIGHTS['Block 5'],
					'Block 6',
					BUILDING_HEIGHTS['Block 6'],
					'Open Auditorium',
					BUILDING_HEIGHTS['Open Auditorium'],
					30
				],
				'fill-extrusion-base': 0,
				'fill-extrusion-opacity': 0,
				'fill-extrusion-vertical-gradient': true
			}
		});

		if (!threeCustomLayer) {
			threeCustomLayer = createThreeCustomLayer();
			map.addLayer(threeCustomLayer);
		}

		map.once('idle', () => {
			void rebuildThreeModels();
		});

		map.addLayer({
			id: 'campus-outline',
			type: 'line',
			source: 'campus',
			filter: ['==', '$type', 'Polygon'],
			paint: {
				'line-color': '#1e293b',
				'line-width': 1.5,
				'line-opacity': 0.5
			}
		});

		map.addLayer({
			id: 'campus-paths',
			type: 'line',
			source: 'campus',
			filter: ['==', '$type', 'LineString'],
			layout: {
				'line-join': 'round',
				'line-cap': 'round'
			},
			paint: {
				'line-color': '#64748b',
				'line-width': 3,
				'line-opacity': 0.35,
				'line-dasharray': [1, 2]
			}
		});

		// Draw the unmapped parallel road between Block 3 and Block 4
		loadUnmappedRoads();

		const isMobile = window.innerWidth < 768;
		map.addLayer({
			id: 'campus-labels',
			type: 'symbol',
			source: 'campus',
			minzoom: 17,
			layout: {
				'text-field': ['get', 'name'],
				'text-size': isMobile ? 12 : 15,
				'text-offset': isMobile ? [0, 1.8] : [0, 1.2],
				'text-font': ['Open Sans Regular', 'Noto Sans Regular', 'Arial Unicode MS Regular'],
				'text-anchor': 'bottom',
				'text-allow-overlap': false
			},
			paint: {
				'text-color': '#0f172a',
				'text-halo-color': '#ffffff',
				'text-halo-width': 3,
				'text-halo-blur': 1
			}
		});

		map.on('mousemove', (e) => {
			const hover = map.queryRenderedFeatures(e.point, {
				layers: ['campus-fill', 'campus-buildings']
			});
			map.getCanvas().style.cursor = hover.length ? 'pointer' : '';
		});

		map.on('click', (e) => {
			const features = map.queryRenderedFeatures(e.point, {
				layers: ['campus-fill', 'campus-buildings']
			});
			if (!features.length) return;
			const feature = features[0];
			const name = feature.properties.name;
			if (!name) return;

			let geometryFallback = null;
			if (feature.geometry?.type === 'Polygon' && feature.geometry.coordinates?.[0]?.[0]) {
				const firstCoord = feature.geometry.coordinates[0][0];
				geometryFallback = Array.isArray(firstCoord) ? firstCoord.slice(0, 2) : firstCoord;
			} else if (feature.geometry?.type === 'Point') {
				geometryFallback = feature.geometry.coordinates.slice(0, 2);
			}

			const targetCoords =
				resolveFeatureDestination(name, feature.properties.destination, geometryFallback) ||
				geometryFallback;
			if (!targetCoords) return;

			dispatch('selectBuilding', {
				name,
				properties: feature.properties,
				coordinates: targetCoords
			});

			if (isNavigating) return;

			const popup = new maplibregl.Popup({ offset: 25 })
				.setLngLat(e.lngLat)
				.setHTML(
					`<div class="popup-content"><b>${name}</b><button id="btn-go" class="popup-btn">🚶 Walk Here</button></div>`
				)
				.addTo(map);

			setTimeout(() => {
				const btn = document.getElementById('btn-go');
				if (btn) btn.onclick = () => navigateTo(targetCoords, name);
			}, 50);
		});
	}

	// ─── Custom campus path layers ─────────────────────────────────────────────
	function loadUnmappedRoads() {
		if (!map) return;

		// ── 1. Full corridor: Block 1 → 2 → 3 → 4 (soft grey walkway) ──────────
		const corridorId = 'campus-walkway-corridor';
		if (!map.getSource(corridorId)) {
			map.addSource(corridorId, {
				type: 'geojson',
				data: {
					type: 'Feature',
					properties: { label: 'Block 1 – 4 Corridor' },
					geometry: { type: 'LineString', coordinates: CAMPUS_WALKWAY_CORRIDOR }
				}
			});

			// Subtle glow
			map.addLayer({
				id: `${corridorId}-glow`,
				type: 'line',
				source: corridorId,
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': '#94a3b8',
					'line-width': 10,
					'line-opacity': 0.15,
					'line-blur': 4
				}
			});

			// Solid grey walkway line
			map.addLayer({
				id: `${corridorId}-line`,
				type: 'line',
				source: corridorId,
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': '#94a3b8',
					'line-width': 4,
					'line-opacity': 0.6
				}
			});
		}
	}

	/**
	 * Given a route from the Directions API, check whether the origin/destination
	 * pair spans the Block 3 ↔ Block 4 unmapped segment and, if so, splice in the
	 * custom waypoints so the drawn polyline covers the missing road.
	 *
	 * @param {number[][]} coords   - Raw route coordinates from the API
	 * @param {number[]}   end      - Final destination [lng, lat]
	 * @param {string}     destName - Destination name (used for quick matching)
	 * @returns {number[][]} Potentially augmented coordinate list
	 */
	function getClosestCorridorPoint(coord, corridor) {
		let minDist = Infinity;
		let closestIdx = 0;
		for (let i = 0; i < corridor.length; i++) {
			const d = getDistance(coord, corridor[i]);
			if (d < minDist) {
				minDist = d;
				closestIdx = i;
			}
		}
		return { dist: minDist, idx: closestIdx, coord: corridor[closestIdx] };
	}

	/**
	 * Walks the surveyed corridor from wherever the API route drops off
	 * to the actual destination, producing one seamless connected polyline.
	 */
	function stitchCorridorToDestination(apiCoords, dest, corridorPath) {
		if (!apiCoords || !apiCoords.length || !corridorPath || !corridorPath.length) return apiCoords;

		const lastApiPt = apiCoords[apiCoords.length - 1];
		const startPoint = getClosestCorridorPoint(lastApiPt, corridorPath);
		const endPoint = getClosestCorridorPoint(dest, corridorPath);

		let subPath;
		if (startPoint.idx <= endPoint.idx) {
			subPath = corridorPath.slice(startPoint.idx, endPoint.idx + 1);
		} else {
			subPath = corridorPath.slice(endPoint.idx, startPoint.idx + 1).reverse();
		}

		const base = [...apiCoords];
		if (
			base.length > 0 &&
			subPath.length > 0 &&
			getDistance(base[base.length - 1], subPath[0]) < 25
		) {
			base.pop(); // remove redundant point at handoff
		}

		const stitched = [...base, ...subPath];
		if (getDistance(stitched[stitched.length - 1], dest) > 2) {
			stitched.push(dest);
		}
		return stitched;
	}

	function injectUnmappedSegmentIfNeeded(coords, end, destName = '') {
		return coords;
	}

	function createThreeCustomLayer() {
		return {
			id: 'campus-3d-models',
			type: 'custom',
			renderingMode: '3d',
			onAdd(mapInstance, gl) {
				threeScene = new THREE.Scene();
				threeCamera = new THREE.PerspectiveCamera();
				threeRenderer = new THREE.WebGLRenderer({
					canvas: mapInstance.getCanvas(),
					context: gl,
					antialias: true
				});
				threeRenderer.autoClear = false;
				threeRenderer.outputColorSpace = THREE.SRGBColorSpace;
				threeRenderer.toneMapping = THREE.ACESFilmicToneMapping;
				threeRenderer.toneMappingExposure = 1.2;

				const ambient = new THREE.AmbientLight(0xffffff, 0.5);
				threeScene.add(ambient);

				const hemi = new THREE.HemisphereLight(0x87ceeb, 0x3a3a3a, 0.8);
				threeScene.add(hemi);

				const sun = new THREE.DirectionalLight(0xffeedd, 2.0);
				sun.position.set(200, 500, 300);
				threeScene.add(sun);

				const fill = new THREE.DirectionalLight(0x4488ff, 0.4);
				fill.position.set(-200, 100, -300);
				threeScene.add(fill);
			},
			render(gl, matrix) {
				if (!threeRenderer || !threeScene || !threeCamera) return;
				if (isNavigating) return; // Hide 3D models when navigating
				threeCamera.projectionMatrix = new THREE.Matrix4().fromArray(matrix);
				threeRenderer.resetState();
				threeRenderer.render(threeScene, threeCamera);
				map.triggerRepaint();
			},
			onRemove() {
				threeModelCache.clear();
				threeScene = null;
				threeCamera = null;
				threeRenderer = null;
			}
		};
	}

	async function loadRouteBlocks() {
		try {
			const res = await fetch('/api/route-blocks');
			if (!res.ok) return;
			const data = await res.json();
			activeRouteBlocksList = (data.blocks || []).filter(isBlockCurrentlyActive);
			routeBlockState = resolveActiveBlocks(activeRouteBlocksList);
			routeBlocksLoaded = true;
			syncBlockedLayersOnMap();
			refreshBlockUserNotice(isNavigating);
			if ((routeBlockState.blockedWalkwayIndices || []).length > 0) {
				// Invalidate cached routes that may use blocked segments
				try {
					const keys = Object.keys(localStorage).filter((k) => k.startsWith('caps-route-'));
					keys.forEach((k) => localStorage.removeItem(k));
				} catch {
					/* ignore */
				}
			}
		} catch (err) {
			console.warn('Route blocks load failed (routing continues unblocked):', err);
		}
	}

	async function loadEventBanners() {
		if (!map) return;
		try {
			eventBanners.forEach((m) => m.remove());
			eventBanners = [];
			if (activeEventListPopup) {
				activeEventListPopup.remove();
				activeEventListPopup = null;
			}

			const res = await fetch('/api/events');
			if (!res.ok) return;
			const events = await res.json();
			const today = new Date().toISOString().split('T')[0];
			const nearEnd = (() => {
				const [y, m, d] = today.split('-').map(Number);
				const dt = new Date(Date.UTC(y, m - 1, d));
				dt.setUTCDate(dt.getUTCDate() + 45);
				return dt.toISOString().split('T')[0];
			})();

			// Group near-future events by location coordinates
			const groups = {};
			for (const event of events) {
				if (!event.date || event.date < today || event.date > nearEnd) continue;

				const coords = getEventCoords(event);
				if (!coords || coords.length < 2) continue;

				const key = `${coords[1].toFixed(5)},${coords[0].toFixed(5)}`;
				if (!groups[key]) {
					groups[key] = {
						coords,
						events: [],
						locationName: getEventVenueName(event)
					};
				}
				groups[key].events.push(event);
			}

			Object.values(groups).forEach(({ coords, events: groupEvents, locationName }) => {
				const el = document.createElement('div');
				el.className = `event-banner-marker ${bannerZoomTier(map.getZoom())}`;

				const count = groupEvents.length;
				const first = groupEvents[0];
				let domainIcon = '📌';
				const domain = first?.domain || '';
				if (domain === 'Cultural') domainIcon = '🎭';
				else if (domain === 'Technical') domainIcon = '💻';
				else if (domain === 'Academic') domainIcon = '📚';
				else if (domain === 'Sports') domainIcon = '🏆';
				else if (count > 1) domainIcon = '📅';

				let title = first?.title || 'Event';
				if (title.length > 14) title = `${title.slice(0, 12)}…`;

				const safeTitle = String(title)
					.replace(/&/g, '&amp;')
					.replace(/</g, '&lt;')
					.replace(/"/g, '&quot;');

				el.innerHTML = `
					<div class="event-banner${count > 1 ? ' event-banner-multi' : ''}" title="${safeTitle}${count > 1 ? ` (${count})` : ''}">
						<span class="event-banner-icon">${count > 1 ? count : domainIcon}</span>
						<span class="event-banner-title">${safeTitle}</span>
					</div>
				`;

				el.addEventListener('click', (e) => {
					e.stopPropagation();
					openEventListPopup(coords, locationName, groupEvents);
				});

				const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
					.setLngLat([coords[0], coords[1]])
					.addTo(map);

				eventBanners.push(marker);
			});

			syncEventBannerScale();
			if (!map._eventBannerZoomBound) {
				map.on('zoom', syncEventBannerScale);
				map.on('zoomend', syncEventBannerScale);
				map._eventBannerZoomBound = true;
			}
		} catch (err) {
			console.warn('Event banners failed:', err);
		}
	}

	function handleIndoorRoomSelect(event) {
		const { name, coords, floor, building } = event.detail;
		if (!name || !coords) return;
		indoorFloor = floor;

		// Navigate to the room entrance using indoor routing
		const entranceCoords = [coords[0], coords[1]];
		navigateTo(entranceCoords, `${building} - ${name} (${floor})`);
	}

	async function initGoogleTiles(scene) {
		if (googleTilesLoaded) return;
		try {
			const { Google3DLoader } = await import('../google3d-overlay.js');
			google3D = new Google3DLoader(map, GOOGLE_API_KEY);
			await google3D.loadIntoScene(scene);
		} catch (err) {
			console.warn('Google 3D tiles init failed:', err);
		}
	}

	async function rebuildThreeModels() {
		if (!map || !threeScene) return;
		const loader = new GLTFLoader();
		const MercatorCoordinate = maplibregl.MercatorCoordinate;
		if (!MercatorCoordinate) return;

		for (let index = threeScene.children.length - 1; index >= 0; index--) {
			const child = threeScene.children[index];
			if (child.userData?.isCampusModel) {
				threeScene.remove(child);
			}
		}

		const features = map.querySourceFeatures('campus') || [];
		for (const feature of features) {
			const name = feature?.properties?.name;
			if (!name || feature.geometry?.type !== 'Polygon') continue;

			const modelUrl = MODEL_REGISTRY[name] || DEFAULT_MODEL_URL;
			if (!modelUrl) continue;

			let gltf = threeModelCache.get(modelUrl);
			if (!gltf) {
				try {
					gltf = await loader.loadAsync(modelUrl);
					threeModelCache.set(modelUrl, gltf);
				} catch (error) {
					continue;
				}
			}

			const clone = gltf.scene.clone(true);
			clone.userData.isCampusModel = true;

			const coordinates = feature.geometry.coordinates?.[0];
			if (!coordinates || !coordinates.length) continue;

			const center = coordinates.reduce(
				(accumulator, point) => {
					accumulator[0] += point[0];
					accumulator[1] += point[1];
					return accumulator;
				},
				[0, 0]
			);
			center[0] /= coordinates.length;
			center[1] /= coordinates.length;

			const bounds = new THREE.Box3().setFromObject(clone);
			const size = bounds.getSize(new THREE.Vector3());
			const maxDimension = Math.max(size.x, size.y, size.z) || 1;
			const scale = MODEL_SCALES[name] || 0.22;

			const altitude = (feature.properties?.height || BUILDING_HEIGHTS[name] || 30) * 1.12;
			const mercator = MercatorCoordinate.fromLngLat({ lng: center[0], lat: center[1] }, altitude);
			const meterScale = mercator.meterInMercatorCoordinateUnits();
			clone.scale.setScalar((scale / maxDimension) * meterScale);

			clone.position.set(mercator.x, mercator.y, mercator.z);
			clone.rotation.x = Math.PI / 2;
			clone.rotation.z = THREE.MathUtils.degToRad(feature.properties?.bearing || 0);

			threeScene.add(clone);
		}
	}

	function decodePolyline(encoded) {
		if (!encoded) return [];
		const len = encoded.length;
		let index = 0;
		const array = [];
		let lat = 0;
		let lng = 0;

		while (index < len) {
			let b;
			let shift = 0;
			let result = 0;
			do {
				b = encoded.charCodeAt(index++) - 63;
				result |= (b & 0x1f) << shift;
				shift += 5;
			} while (b >= 0x20);
			const dlat = result & 1 ? ~(result >> 1) : result >> 1;
			lat += dlat;

			shift = 0;
			result = 0;
			do {
				b = encoded.charCodeAt(index++) - 63;
				result |= (b & 0x1f) << shift;
				shift += 5;
			} while (b >= 0x20);
			const dlng = result & 1 ? ~(result >> 1) : result >> 1;
			lng += dlng;

			array.push([lng * 1e-5, lat * 1e-5]);
		}
		return array;
	}

	async function getRoute(start, end, fitToRoute = false, destinationName = '') {
		if (!map || !map.getStyle()) return;
		try {
			const lowerName = (destinationName || '').toLowerCase();

			// Full connected indoor corridor path from Block 1 -> Block 2 -> Block 3 -> Block 4 -> Road Entry
			const fullCorridorPath = [...CAMPUS_WALKWAY_CORRIDOR, ...UNMAPPED_ROAD_B3_B4.slice(1)];

			const startCorridor = getClosestCorridorPoint(start, fullCorridorPath);
			const endCorridor = getClosestCorridorPoint(end, fullCorridorPath);

			const isCorridorNamedDest =
				lowerName.includes('block 1') ||
				lowerName.includes('block 2') ||
				lowerName.includes('block 3') ||
				lowerName.includes('block 4') ||
				lowerName.includes('health') ||
				lowerName.includes('caps') ||
				lowerName.includes('electric') ||
				lowerName.includes('student center');

			// Indoor corridor ONLY when walker is already on it (block-to-block indoors).
			// Coming from Devdan / Architecture / roads must NOT be forced through buildings.
			const bothOnIndoorCorridor = startCorridor.dist < 45 && endCorridor.dist < 45;

			if (bothOnIndoorCorridor && isCorridorNamedDest) {
				let subPath;
				if (startCorridor.idx <= endCorridor.idx) {
					subPath = fullCorridorPath.slice(startCorridor.idx, endCorridor.idx + 1);
				} else {
					subPath = fullCorridorPath.slice(endCorridor.idx, startCorridor.idx + 1).reverse();
				}

				const directCoords = [start];
				for (const pt of subPath) {
					if (getDistance(directCoords[directCoords.length - 1], pt) > 3) {
						directCoords.push(pt);
					}
				}
				if (getDistance(directCoords[directCoords.length - 1], end) > 3) {
					directCoords.push(end);
				}

				setCachedRoute(start, end, directCoords);
				routeAlternatives = [];
				selectedRouteIndex = 0;
				routePickerOpen = false;
				logRouteTripStart({
					start,
					end,
					routeSource: 'indoor_corridor',
					altCount: 1,
					selectedAltIndex: 0,
					routeLabel: 'Via indoor corridor',
					meters: pathLengthLocal(directCoords),
					etaMinutes: Math.max(1, Math.round(pathLengthLocal(directCoords) / 80)),
					classesUsed: ['indoor']
				});
				drawRoute(directCoords, fitToRoute);
				return;
			}

			// Prefer outdoor walkways for normal campus trips (never cut through buildings).
			const alts = findOutdoorRouteAlternatives(start, end, {
				...getOutdoorRouteOptions(),
				k: 3
			});
			if (alts.length >= 1) {
				routeAlternatives = alts.map((a) => ({
					coordinates: a.coordinates,
					meters: a.meters,
					etaMinutes: a.etaMinutes,
					label: a.label,
					classesUsed: a.classesUsed || []
				}));
				const isFreshChoice = !tripStartLogged;
				if (isFreshChoice) {
					selectedRouteIndex = 0;
					routePickerOpen = alts.length > 1;
				} else {
					selectedRouteIndex = Math.min(
						selectedRouteIndex,
						Math.max(0, routeAlternatives.length - 1)
					);
				}
				const idx = selectedRouteIndex;
				const chosen = routeAlternatives[idx];
				setCachedRoute(start, end, chosen.coordinates);
				logRouteTripStart({
					start,
					end,
					routeSource: 'outdoor',
					altCount: alts.length,
					selectedAltIndex: idx,
					routeLabel: chosen.label,
					meters: chosen.meters,
					etaMinutes: chosen.etaMinutes,
					classesUsed: chosen.classesUsed || []
				});
				drawRouteNetwork(routeAlternatives, idx, fitToRoute || isFreshChoice);
				etaMinutes = chosen.etaMinutes;
				distanceRemaining = Math.round(chosen.meters);
				return;
			}

			routeAlternatives = [];
			selectedRouteIndex = 0;
			routePickerOpen = false;

			// Fallback: Ola walking directions to the outdoor destination (no indoor-corridor stitch).
			const targetEnd = end;

			const cachedRoute = getCachedRoute(start, targetEnd);
			if (cachedRoute) {
				drawRoute([...cachedRoute], fitToRoute);
				return;
			}

			let res;
			if (useClassicMode) {
				const url = `${DIRECTIONS_ENDPOINT}?origin=${start[1]},${start[0]}&destination=${targetEnd[1]},${targetEnd[0]}&mode=walking&steps=true&overview=full&alternatives=false&api_key=${CONFIG.OLA_MAPS_API_KEY}`;
				res = await fetch(url, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: '{}'
				});
			} else {
				const url = `${DIRECTIONS_ENDPOINT}?origin=${start[1]},${start[0]}&destination=${targetEnd[1]},${targetEnd[0]}&mode=walking&steps=true&overview=full&alternatives=false`;
				const proxyUrl = `/api/ola-proxy?url=${encodeURIComponent(url)}`;
				res = await fetch(proxyUrl, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: '{}'
				});
			}
			const data = await res.json();

			if (!data.routes || !data.routes.length) {
				alert('No campus walking route found. Try again when you are closer to the destination.');
				return;
			}

			const route = data.routes[0];
			let rawCoords = [];
			if (route.overview_polyline) {
				rawCoords = decodePolyline(route.overview_polyline);
			} else if (route.geometry && route.geometry.coordinates) {
				rawCoords = route.geometry.coordinates;
			} else {
				alert('Route geometry format not recognized.');
				return;
			}

			if (end && Array.isArray(end) && end.length >= 2) {
				const lastPt = rawCoords[rawCoords.length - 1];
				const isDiff =
					Math.abs(lastPt[0] - end[0]) > 0.000001 || Math.abs(lastPt[1] - end[1]) > 0.000001;
				if (isDiff) rawCoords.push(end);
			}

			setCachedRoute(start, targetEnd, rawCoords);
			routeAlternatives = [];
			selectedRouteIndex = 0;
			routePickerOpen = false;
			logRouteTripStart({
				start,
				end: targetEnd,
				routeSource: 'ola',
				altCount: 1,
				selectedAltIndex: 0,
				routeLabel: 'Ola walking',
				meters: pathLengthLocal(rawCoords),
				etaMinutes: Math.max(1, Math.round(pathLengthLocal(rawCoords) / 80))
			});
			drawRoute(rawCoords, fitToRoute);
		} catch (err) {
			console.error(err);
			alert('Routing request failed: ' + err.message);
		}
	}

	function getRouteCacheKey(start, end) {
		const rounded = [...start, ...end].map((value) => Number(value).toFixed(5));
		return `${ROUTE_CACHE_PREFIX}${rounded.join(',')}`;
	}

	function getCachedRoute(start, end) {
		try {
			const raw = localStorage.getItem(getRouteCacheKey(start, end));
			if (!raw) return null;

			const cached = JSON.parse(raw);
			if (!cached?.coordinates || Date.now() - cached.createdAt > CONFIG.ROUTE_CACHE_TTL_MS) {
				localStorage.removeItem(getRouteCacheKey(start, end));
				return null;
			}

			return cached.coordinates;
		} catch (err) {
			console.warn('Route cache read failed:', err);
			return null;
		}
	}

	function setCachedRoute(start, end, coordinates) {
		try {
			localStorage.setItem(
				getRouteCacheKey(start, end),
				JSON.stringify({
					createdAt: Date.now(),
					coordinates
				})
			);
		} catch (err) {
			console.warn('Route cache write failed:', err);
		}
	}

	function pathLengthLocal(path) {
		if (!path || path.length < 2) return 0;
		let len = 0;
		for (let i = 0; i < path.length - 1; i++) len += getDistance(path[i], path[i + 1]);
		return len;
	}

	function logRouteTripStart(payload) {
		if (!activeTripId || tripStartLogged || tripCompleted) return;
		tripStartLogged = true;
		trackRouteTrip({
			tripId: activeTripId,
			event: 'start',
			destinationName: currentDestinationName || payload.destinationName,
			...payload
		});
	}

	function pulseSelectedRouteVisual() {
		routeSelectPulse = false;
		if (routeSelectPulseTimer) clearTimeout(routeSelectPulseTimer);
		// retrigger CSS animation
		requestAnimationFrame(() => {
			routeSelectPulse = true;
			routeSelectPulseTimer = setTimeout(() => {
				routeSelectPulse = false;
			}, 420);
		});
		if (map?.getLayer('route')) {
			try {
				map.setPaintProperty('route', 'line-width', 12);
				map.setPaintProperty('route-bg', 'line-width', 18);
				setTimeout(() => {
					if (!map?.getLayer('route')) return;
					map.setPaintProperty('route', 'line-width', 8);
					map.setPaintProperty('route-bg', 'line-width', 14);
				}, 320);
			} catch {
				/* ignore */
			}
		}
	}

	function previewRouteAlternative(index) {
		if (!routeAlternatives[index]) return;
		selectedRouteIndex = index;
		const chosen = routeAlternatives[index];
		drawRouteNetwork(routeAlternatives, index, false);
		etaMinutes = chosen.etaMinutes;
		distanceRemaining = Math.round(chosen.meters);
		pulseSelectedRouteVisual();
	}

	function confirmRouteAlternative() {
		selectRouteAlternative(selectedRouteIndex, { fit: true, fromPicker: true });
	}

	function selectRouteAlternative(index, { fit = false, fromPicker = true } = {}) {
		if (!routeAlternatives[index]) return;
		selectedRouteIndex = index;
		const chosen = routeAlternatives[index];
		drawRouteNetwork(routeAlternatives, index, fit);
		etaMinutes = chosen.etaMinutes;
		distanceRemaining = Math.round(chosen.meters);
		pulseSelectedRouteVisual();
		// Hide the card selector after confirm; keep other paths visible on the map
		routePickerOpen = false;
		if (activeTripId && !tripCompleted) {
			trackRouteTrip({
				tripId: activeTripId,
				event: 'select',
				selectedAltIndex: index,
				routeLabel: chosen.label,
				meters: chosen.meters,
				etaMinutes: chosen.etaMinutes,
				classesUsed: chosen.classesUsed || []
			});
		}
	}

	function clearAltRouteLayers() {
		if (!map) return;
		if (map.getSource('route-alts')) {
			map.getSource('route-alts').setData({ type: 'FeatureCollection', features: [] });
		}
	}

	function ensureRouteLayers() {
		if (!map) return;

		if (!map.getSource('route-alts')) {
			map.addSource('route-alts', {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: [] }
			});
			map.addLayer({
				id: 'route-alts-casing',
				type: 'line',
				source: 'route-alts',
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': '#ffffff',
					'line-width': 10,
					'line-opacity': 0.9
				}
			});
			map.addLayer({
				id: 'route-alts',
				type: 'line',
				source: 'route-alts',
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': '#94a3b8',
					'line-width': 6,
					'line-opacity': 0.85
				}
			});
			// Wide invisible hit target for tapping a grey route
			map.addLayer({
				id: 'route-alts-hit',
				type: 'line',
				source: 'route-alts',
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': '#000000',
					'line-width': 28,
					'line-opacity': 0.01
				}
			});
			map.on('click', 'route-alts-hit', (e) => {
				const f = e.features?.[0];
				const idx = f?.properties?.index;
				if (idx == null) return;
				selectRouteAlternative(Number(idx), { fit: false, fromPicker: true });
			});
			map.on('mouseenter', 'route-alts-hit', () => {
				map.getCanvas().style.cursor = 'pointer';
			});
			map.on('mouseleave', 'route-alts-hit', () => {
				map.getCanvas().style.cursor = '';
			});
		}

		if (!map.getSource('route')) {
			map.addSource('route', {
				type: 'geojson',
				data: {
					type: 'Feature',
					properties: {},
					geometry: { type: 'LineString', coordinates: [] }
				}
			});
			map.addLayer({
				id: 'route-bg',
				type: 'line',
				source: 'route',
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': '#1d4ed8',
					'line-width': 14,
					'line-opacity': 0.28
				}
			});
			map.addLayer({
				id: 'route',
				type: 'line',
				source: 'route',
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': '#2563eb',
					'line-width': 8,
					'line-opacity': 0.98,
					'line-dasharray': [0, 4, 3, 2]
				}
			});
		}
	}

	/**
	 * Google Maps–style: draw all alternatives in grey, selected route in blue on top.
	 * @param {{ coordinates: number[][] }[]} alts
	 * @param {number} selectedIdx
	 * @param {boolean} fitToRoute
	 */
	function drawRouteNetwork(alts, selectedIdx = 0, fitToRoute = false) {
		if (!map || !alts?.length) return;
		ensureRouteLayers();

		const selected = alts[selectedIdx] || alts[0];
		activeRouteCoords = selected.coordinates;
		selectedRouteIndex = selectedIdx;

		const otherFeatures = alts
			.map((alt, i) => ({
				type: 'Feature',
				properties: { index: i },
				geometry: { type: 'LineString', coordinates: alt.coordinates }
			}))
			.filter((_, i) => i !== selectedIdx);

		map.getSource('route-alts').setData({
			type: 'FeatureCollection',
			features: otherFeatures
		});

		map.getSource('route').setData({
			type: 'Feature',
			properties: { selected: true },
			geometry: {
				type: 'LineString',
				coordinates: selected.coordinates
			}
		});

		// Keep selected route layers above alternatives
		try {
			if (map.getLayer('route-bg')) map.moveLayer('route-bg');
			if (map.getLayer('route')) map.moveLayer('route');
		} catch {
			/* style may not be ready */
		}

		if (fitToRoute) {
			const allCoords = alts.flatMap((a) => a.coordinates || []);
			if (allCoords.length) fitRouteBounds(allCoords);
		}
	}

	function drawRoute(coordinates, fitToRoute = false) {
		ensureRouteLayers();
		clearAltRouteLayers();
		activeRouteCoords = coordinates;
		routeAlternatives = [];
		selectedRouteIndex = 0;
		routePickerOpen = false;
		map.getSource('route').setData({
			type: 'Feature',
			properties: {},
			geometry: {
				type: 'LineString',
				coordinates
			}
		});
		if (fitToRoute) {
			fitRouteBounds(coordinates);
		}
	}

	function fitRouteBounds(coordinates) {
		let n = -90,
			s = 90,
			e = -180,
			w = 180;
		coordinates.forEach((p) => {
			n = Math.max(n, p[1]);
			s = Math.min(s, p[1]);
			e = Math.max(e, p[0]);
			w = Math.min(w, p[0]);
		});

		const padding =
			window.innerWidth < 769
				? { top: 120, bottom: 180, left: 40, right: 40 }
				: { top: 100, bottom: 100, left: 80, right: 430 };

		map.fitBounds(
			[
				[w, s],
				[e, n]
			],
			{
				padding,
				duration: 1500,
				maxZoom: 19
			}
		);
	}

	function clearRouteConnector() {
		if (map && map.getSource('route-connector')) {
			map.getSource('route-connector').setData({
				type: 'FeatureCollection',
				features: []
			});
		}
	}
</script>

<div class="map-shell" class:mobile-nav={isNavigating}>
	<div id="map"></div>

	<FloorPlan
		{map}
		buildingName={indoorBuilding}
		visible={showFloorPlan}
		on:selectRoom={handleIndoorRoomSelect}
	/>

	{#if showFloorPlan}
		<button class="exit-indoor-btn" on:click={exitIndoorMode} aria-label="Exit floor plan">
			<span class="exit-indoor-icon">✕</span>
			<span class="exit-indoor-text">Exit map view</span>
		</button>
	{/if}

	{#if campusBlockSummaries.length > 0 && !showFloorPlan && !isNavigating}
		<div class="campus-blocks-chip" role="status" aria-live="polite">
			<span class="chip-icon" aria-hidden="true">🚧</span>
			<span class="chip-text">
				{campusBlockSummaries.length} blocked on campus
			</span>
		</div>
	{/if}

	{#if routePickerOpen && routeAlternatives.length > 1}
		{@const chosen = routeAlternatives[selectedRouteIndex] || routeAlternatives[0]}
		<div
			class="route-sheet"
			class:pulse={routeSelectPulse}
			role="dialog"
			aria-label="Choose a route"
		>
			<div class="route-sheet-grab" aria-hidden="true"></div>
			<div class="route-sheet-header">
				<div class="route-sheet-dest">
					<span class="route-sheet-kicker">Walking to</span>
					<span class="route-sheet-title">{currentDestinationName || 'Destination'}</span>
				</div>
				<div class="route-sheet-summary">
					<span class="route-sheet-eta">{chosen?.etaMinutes ?? '—'} min</span>
					<span class="route-sheet-dot" aria-hidden="true">·</span>
					<span class="route-sheet-meters"
						>{chosen ? Math.round(chosen.meters) : '—'} m</span
					>
				</div>
				<p class="route-sheet-hint">All options are on the map — pick one, then start</p>
			</div>
			<div class="route-sheet-cards" role="listbox">
				{#each routeAlternatives as alt, i}
					<button
						type="button"
						class="route-card"
						class:selected={selectedRouteIndex === i}
						class:pulse={routeSelectPulse && selectedRouteIndex === i}
						role="option"
						aria-selected={selectedRouteIndex === i}
						on:click={() => previewRouteAlternative(i)}
					>
						<span class="route-card-swatch" class:on={selectedRouteIndex === i} aria-hidden="true"
						></span>
						<span class="route-card-eta">{alt.etaMinutes} min</span>
						<span class="route-card-dist">{Math.round(alt.meters)} m</span>
						<span class="route-card-via">{alt.label || `Route ${i + 1}`}</span>
					</button>
				{/each}
			</div>
			<div class="route-sheet-actions">
				<button type="button" class="route-sheet-cancel" on:click={() => stopNavigation()}>
					Cancel
				</button>
				<button type="button" class="route-sheet-confirm" on:click={confirmRouteAlternative}>
					Start · {chosen?.etaMinutes ?? '—'} min
				</button>
			</div>
		</div>
	{/if}
</div>

{#if showRecenterBtn}
	<button
		class="recenter-btn"
		class:navigating={isNavigating}
		on:click={handleRecenter}
		aria-label="Recenter Map"
	>
		<span class="icon">📍</span>
	</button>
{/if}

{#if showNavOverlay}
	<div class="nav-overlay" aria-live="polite">
		<div class="nav-overlay-inner">
			<div class="nav-overlay-top">
				<span class="nav-overlay-destination">{currentDestinationName}</span>
			</div>
			<div class="nav-overlay-instruction">
				<span class="nav-instr-icon">{getInstructionIcon(nextInstruction)}</span>
				<span>{nextInstruction || 'Proceed to destination'}</span>
			</div>
			<div class="nav-overlay-stats">
				<div class="nav-overlay-stat">
					<span class="nav-overlay-stat-value"
						>{distanceRemaining != null ? `${distanceRemaining}` : '--'}</span
					>
					<span class="nav-overlay-stat-label">m</span>
				</div>
				<div class="nav-overlay-divider"></div>
				<div class="nav-overlay-stat">
					<span class="nav-overlay-stat-value">{etaMinutes != null ? `${etaMinutes}` : '--'}</span>
					<span class="nav-overlay-stat-label">min</span>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.map-shell {
		position: relative;
		width: 100%;
		height: 100%;
	}

	#map {
		width: 100%;
		height: 100%;
	}

	.recenter-btn {
		position: absolute;
		bottom: 45px;
		right: 10px;
		width: 52px;
		height: 52px;
		background: rgba(255, 255, 255, 0.9);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		color: var(--primary, #6366f1);
		border: 1px solid rgba(0, 0, 0, 0.08);
		border-radius: 50%;
		font-weight: 600;
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15);
		cursor: pointer;
		z-index: 999;
		transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
	}

	.recenter-btn .icon {
		font-size: 24px;
	}

	.recenter-btn:hover {
		transform: scale(1.1);
		background: #ffffff;
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.2);
	}

	.recenter-btn:active {
		transform: scale(0.9);
	}

	.campus-blocks-chip {
		position: absolute;
		left: 12px;
		bottom: 52px;
		z-index: 998;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		border-radius: 999px;
		background: rgba(255, 247, 237, 0.95);
		border: 1px solid #fed7aa;
		color: #9a3412;
		font-size: 12px;
		font-weight: 700;
		box-shadow: 0 6px 18px rgba(154, 52, 18, 0.15);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		pointer-events: none;
		max-width: calc(100% - 80px);
	}

	.campus-blocks-chip .chip-icon {
		font-size: 14px;
		line-height: 1;
	}

	.campus-blocks-chip .chip-text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	@media (max-width: 768px) {
		.campus-blocks-chip {
			left: 10px;
			bottom: calc(72px + env(safe-area-inset-bottom, 0px));
			font-size: 11px;
			padding: 7px 10px;
			max-width: calc(100% - 24px);
		}

		:global(.maplibregl-ctrl-bottom-left),
		:global(.maplibregl-ctrl-bottom-right) {
			margin-bottom: calc(8px + env(safe-area-inset-bottom, 0px)) !important;
		}

		.map-shell.mobile-nav :global(.maplibregl-ctrl-bottom-left),
		.map-shell.mobile-nav :global(.maplibregl-ctrl-bottom-right) {
			margin-bottom: calc(92px + env(safe-area-inset-bottom, 0px)) !important;
		}
	}

	@media (max-width: 768px) {
		.recenter-btn {
			bottom: 16px;
			right: 16px;
			width: 40px;
			height: 40px;
			box-shadow: 0 4px 15px rgba(0, 0, 0, 0.12);
		}

		.recenter-btn .icon {
			font-size: 25px;
		}

		/* Lift the button above the bottom trip-sheet / bars so it's never clipped */
		.recenter-btn.navigating {
			bottom: calc(96px + env(safe-area-inset-bottom, 0px));
		}
	}

	@media (min-width: 769px) {
		.recenter-btn {
			bottom: 45px;
			right: 10px;
		}
	}

	.route-sheet {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 1010;
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 8px 16px calc(16px + env(safe-area-inset-bottom, 0px));
		border-radius: 22px 22px 0 0;
		background: #ffffff;
		box-shadow: 0 -12px 40px rgba(15, 23, 42, 0.2);
		pointer-events: auto;
		animation: routeSheetRise 0.38s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes routeSheetRise {
		from {
			opacity: 0.4;
			transform: translateY(40%);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	.route-sheet.pulse {
		animation:
			routeSheetRise 0.38s cubic-bezier(0.22, 1, 0.36, 1),
			routeSheetGlow 0.4s ease;
	}

	@keyframes routeSheetGlow {
		0% {
			box-shadow: 0 -12px 40px rgba(15, 23, 42, 0.2);
		}
		50% {
			box-shadow: 0 -12px 48px rgba(37, 99, 235, 0.28);
		}
		100% {
			box-shadow: 0 -12px 40px rgba(15, 23, 42, 0.2);
		}
	}

	.route-sheet-grab {
		width: 40px;
		height: 4px;
		border-radius: 999px;
		background: #cbd5e1;
		margin: 4px auto 2px;
	}

	.route-sheet-header {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.route-sheet-dest {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.route-sheet-kicker {
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #64748b;
	}

	.route-sheet-title {
		font-size: 18px;
		font-weight: 800;
		color: #0f172a;
		line-height: 1.2;
	}

	.route-sheet-summary {
		display: flex;
		align-items: baseline;
		gap: 6px;
		margin-top: 2px;
	}

	.route-sheet-eta {
		font-size: 22px;
		font-weight: 800;
		color: #1d4ed8;
		letter-spacing: -0.02em;
	}

	.route-sheet-dot {
		color: #94a3b8;
		font-weight: 700;
	}

	.route-sheet-meters {
		font-size: 14px;
		font-weight: 600;
		color: #475569;
	}

	.route-sheet-hint {
		margin: 0;
		font-size: 12px;
		color: #64748b;
	}

	.route-sheet-cards {
		display: flex;
		gap: 10px;
		overflow-x: auto;
		scrollbar-width: none;
		-webkit-overflow-scrolling: touch;
		padding: 2px 0 4px;
	}

	.route-sheet-cards::-webkit-scrollbar {
		display: none;
	}

	.route-sheet-actions {
		display: grid;
		grid-template-columns: 1fr 1.6fr;
		gap: 10px;
	}

	.route-sheet-cancel {
		border: 1px solid #e2e8f0;
		border-radius: 14px;
		padding: 14px 12px;
		background: #f8fafc;
		color: #334155;
		font-size: 14px;
		font-weight: 700;
		cursor: pointer;
	}

	.route-sheet-confirm {
		border: none;
		border-radius: 14px;
		padding: 14px 12px;
		background: #2563eb;
		color: #fff;
		font-size: 14px;
		font-weight: 800;
		cursor: pointer;
		box-shadow: 0 8px 20px rgba(37, 99, 235, 0.32);
	}

	.route-sheet-confirm:active {
		transform: scale(0.98);
	}

	.route-card {
		flex: 0 0 auto;
		min-width: 128px;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		padding: 12px 14px;
		border: 2px solid #e2e8f0;
		border-radius: 14px;
		background: #f8fafc;
		cursor: pointer;
		text-align: left;
		color: #0f172a;
		transition:
			border-color 0.18s ease,
			background 0.18s ease,
			transform 0.18s ease,
			box-shadow 0.18s ease;
	}

	.route-card.selected {
		border-color: #2563eb;
		background: #eff6ff;
		box-shadow: 0 0 0 1px #2563eb;
	}

	.route-card.pulse {
		animation: routeCardPop 0.38s cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes routeCardPop {
		0% {
			transform: scale(1);
		}
		35% {
			transform: scale(1.06);
		}
		100% {
			transform: scale(1);
		}
	}

	.route-card-swatch {
		width: 100%;
		height: 4px;
		border-radius: 999px;
		background: #94a3b8;
		margin-bottom: 4px;
	}

	.route-card-swatch.on {
		background: #2563eb;
	}

	.route-card-eta {
		font-size: 17px;
		font-weight: 800;
		letter-spacing: -0.02em;
		color: #1d4ed8;
	}

	.route-card.selected .route-card-eta {
		color: #1e40af;
	}

	.route-card-dist {
		font-size: 12px;
		color: #64748b;
		font-weight: 600;
	}

	.route-card-via {
		font-size: 11px;
		color: #475569;
		max-width: 140px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.exit-indoor-btn {
		position: absolute;
		top: 10px;
		left: 10px;
		z-index: 1000;
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 8px 14px;
		border: 1px solid rgba(255, 255, 255, 0.3);
		border-radius: 12px;
		background: rgba(15, 23, 42, 0.85);
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		color: white;
		font-size: 12px;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.2s ease;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
	}

	.exit-indoor-btn:hover {
		background: rgba(239, 68, 68, 0.85);
		border-color: rgba(239, 68, 68, 0.5);
	}

	.exit-indoor-icon {
		font-size: 12px;
		font-weight: 800;
	}

	.exit-indoor-text {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.3px;
	}

	.nav-overlay {
		position: absolute;
		top: 16px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 1000;
		pointer-events: none;
		max-width: 90vw;
	}

	.nav-overlay-inner {
		background: rgba(15, 23, 42, 0.92);
		backdrop-filter: blur(20px);
		-webkit-backdrop-filter: blur(20px);
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 16px;
		padding: 12px 20px 14px;
		min-width: 240px;
		text-align: center;
		box-shadow: 0 8px 40px rgba(0, 0, 0, 0.5);
	}

	.nav-overlay-top {
		margin-bottom: 8px;
	}

	.nav-overlay-destination {
		color: rgba(255, 255, 255, 0.5);
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.5px;
		text-transform: uppercase;
	}

	.nav-overlay-instruction {
		color: #ffffff;
		font-size: 20px;
		font-weight: 800;
		letter-spacing: -0.2px;
		margin-bottom: 10px;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
	}

	.nav-instr-icon {
		font-size: 22px;
	}

	.nav-overlay-stats {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0;
		background: rgba(255, 255, 255, 0.06);
		border-radius: 10px;
		padding: 6px 4px;
	}

	.nav-overlay-stat {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 2px 8px;
	}

	.nav-overlay-divider {
		width: 1px;
		height: 24px;
		background: rgba(255, 255, 255, 0.1);
	}

	.nav-overlay-stat-value {
		color: #22c55e;
		font-size: 18px;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}

	.nav-overlay-stat-label {
		color: rgba(255, 255, 255, 0.5);
		font-size: 11px;
		font-weight: 600;
	}

	@media (max-width: 768px) {
		.nav-overlay {
			display: none !important;
		}

		.nav-overlay-inner {
			padding: 10px 14px 12px;
			min-width: 200px;
		}

		.nav-overlay-instruction {
			font-size: 17px;
		}

		.nav-overlay-stat-value {
			font-size: 15px;
		}
	}

	:global(.user-marker-wrap) {
		position: relative;
		width: 24px;
		height: 24px;
		pointer-events: auto;
	}

	:global(.user-marker-wrap.navigating) {
		width: 32px;
		height: 32px;
	}

	:global(.user-marker-wrap.navigating .user-heading-cone) {
		width: 120px;
		height: 120px;
		background: conic-gradient(
			from -30deg at 50% 100%,
			rgba(59, 130, 246, 0) 0deg,
			rgba(59, 130, 246, 0.7) 30deg,
			rgba(59, 130, 246, 0) 60deg,
			rgba(59, 130, 246, 0) 360deg
		);
	}

	:global(.user-marker-wrap.navigating .user-marker-glow) {
		width: 30px;
		height: 36px;
		background-color: #3b82f6;
		border: 3px solid white;
		border-radius: 4px;
		box-shadow: 0 4px 14px rgba(59, 130, 246, 0.6);
		clip-path: polygon(50% 0%, 0% 100%, 50% 78%, 100% 100%);
		animation: none;
		transition: transform 150ms cubic-bezier(0.25, 0.8, 0.25, 1);
	}

	:global(.user-heading-cone) {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 90px;
		height: 90px;
		background: conic-gradient(
			from -25deg at 50% 100%,
			rgba(59, 130, 246, 0) 0deg,
			rgba(59, 130, 246, 0.55) 25deg,
			rgba(59, 130, 246, 0) 50deg,
			rgba(59, 130, 246, 0) 360deg
		);
		transform: translate(-50%, -100%) rotate(0deg);
		transform-origin: 50% 100%;
		filter: blur(1px);
		pointer-events: none;
	}

	:global(.user-marker-glow) {
		position: absolute;
		left: 50%;
		top: 50%;
		transform: translate(-50%, -50%);
		width: 20px;
		height: 20px;
		background-color: #3b82f6;
		border-radius: 50%;
		border: 3px solid white;
		box-shadow: 0 0 0 rgba(59, 130, 246, 0.4);
		animation: pulse 2s infinite;
	}

	@keyframes pulse {
		0% {
			box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.7);
		}
		70% {
			box-shadow: 0 0 0 10px rgba(59, 130, 246, 0);
		}
		100% {
			box-shadow: 0 0 0 0 rgba(59, 130, 246, 0);
		}
	}

	:global(.popup-btn) {
		margin-top: 5px;
		background: #22c55e;
		color: white;
		border: none;
		padding: 8px 14px;
		border-radius: 8px;
		cursor: pointer;
		width: 100%;
		font-weight: 600;
		font-size: 13px;
	}

	:global(.event-list-popup-wrap) {
		z-index: 40;
		max-width: min(300px, calc(100vw - 28px)) !important;
	}

	:global(.event-list-popup-wrap .maplibregl-popup-content) {
		padding: 0;
		border-radius: 14px;
		overflow: hidden;
		box-shadow: 0 12px 32px rgba(15, 23, 42, 0.22);
		max-width: min(300px, calc(100vw - 28px));
	}

	:global(.event-list-popup) {
		min-width: min(220px, calc(100vw - 40px));
		max-width: min(280px, calc(100vw - 40px));
		background: #fff;
		color: #0f172a;
	}

	:global(.event-list-head) {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 10px;
		padding: 10px 12px 8px;
		border-bottom: 1px solid #e2e8f0;
		background: #f8fafc;
	}

	:global(.event-list-head strong) {
		font-size: 13px;
		color: #1e293b;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	:global(.event-list-head span) {
		font-size: 11px;
		font-weight: 700;
		color: #6366f1;
		white-space: nowrap;
		flex-shrink: 0;
	}

	:global(.event-list-body) {
		display: flex;
		flex-direction: column;
		max-height: min(34vh, 220px);
		overflow-y: auto;
		-webkit-overflow-scrolling: touch;
		padding: 6px;
		gap: 4px;
	}

	:global(.event-list-item) {
		display: grid;
		grid-template-columns: auto 1fr auto;
		align-items: center;
		gap: 8px;
		width: 100%;
		border: 1px solid transparent;
		border-radius: 10px;
		background: #fff;
		padding: 8px 8px;
		text-align: left;
		cursor: pointer;
		color: inherit;
		font: inherit;
	}

	:global(.event-list-item:hover),
	:global(.event-list-item:active) {
		background: #eef2ff;
		border-color: rgba(99, 102, 241, 0.35);
	}

	:global(.event-list-domain) {
		font-size: 14px;
		line-height: 1;
	}

	:global(.event-list-copy) {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	:global(.event-list-title) {
		font-size: 12px;
		font-weight: 700;
		color: #0f172a;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	:global(.event-list-meta) {
		font-size: 10px;
		color: #64748b;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	:global(.event-list-go) {
		flex-shrink: 0;
		font-size: 11px;
		font-weight: 800;
		color: #fff;
		background: #4f46e5;
		border-radius: 8px;
		padding: 5px 8px;
	}

	:global(.popup-content) {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	:global(.popup-content b) {
		font-size: 15px;
		color: #1a1a2e;
	}

	:global(.event-banner-marker) {
		pointer-events: auto;
		cursor: pointer;
		z-index: 100;
		transition: transform 0.12s ease;
	}

	:global(.event-banner-marker:hover) {
		z-index: 200;
		transform: scale(1.15);
	}

	/* Default / far: tiny pin — almost no footprint on buildings */
	:global(.event-banner-far),
	:global(.event-banner-mid),
	:global(.event-banner-near) {
		transform: none;
	}

	:global(.event-banner) {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0;
		width: 22px;
		height: 22px;
		min-width: 22px;
		padding: 0;
		border-radius: 50%;
		background: linear-gradient(135deg, #7c3aed, #6366f1);
		color: white;
		font-size: 10px;
		font-weight: 800;
		white-space: nowrap;
		box-shadow:
			0 1px 5px rgba(15, 23, 42, 0.35),
			0 0 0 1.5px rgba(255, 255, 255, 0.9);
		letter-spacing: 0;
		position: relative;
		max-width: 22px;
		line-height: 1;
		overflow: hidden;
	}

	:global(.event-banner-multi) {
		background: linear-gradient(135deg, #4f46e5, #0ea5e9);
	}

	:global(.event-banner-title),
	:global(.event-banner-dot),
	:global(.event-banner-count) {
		display: none;
	}

	:global(.event-banner-icon) {
		font-size: 10px;
		line-height: 1;
		flex-shrink: 0;
	}

	/* Mid zoom: slightly larger dot */
	:global(.event-banner-mid .event-banner) {
		width: 24px;
		height: 24px;
		min-width: 24px;
		max-width: 24px;
	}

	:global(.event-banner-mid .event-banner-icon) {
		font-size: 11px;
	}

	/* Very close only: compact chip with short title */
	:global(.event-banner-near .event-banner) {
		width: auto;
		min-width: 0;
		height: 22px;
		max-width: 88px;
		padding: 0 6px 0 5px;
		gap: 4px;
		border-radius: 999px;
		font-size: 10px;
		justify-content: flex-start;
		overflow: hidden;
	}

	:global(.event-banner-near .event-banner-icon) {
		font-size: 10px;
	}

	:global(.event-banner-near .event-banner-title) {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
		flex: 1;
		font-size: 10px;
		font-weight: 700;
		max-width: 64px;
	}

	/* Poster-style banner with image */
	:global(.event-poster-banner) {
		position: relative;
		width: 80px;
		height: 80px;
		border-radius: 14px;
		overflow: hidden;
		box-shadow:
			0 6px 24px rgba(0, 0, 0, 0.25),
			0 0 0 2px rgba(255, 255, 255, 0.2);
		transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
	}

	:global(.event-poster-banner:hover) {
		transform: scale(1.15);
		box-shadow:
			0 10px 35px rgba(0, 0, 0, 0.35),
			0 0 0 3px rgba(255, 255, 255, 0.3);
	}

	:global(.event-poster-img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	:global(.event-poster-overlay) {
		position: absolute;
		bottom: 0;
		left: 0;
		right: 0;
		padding: 4px 6px;
		background: linear-gradient(transparent, rgba(0, 0, 0, 0.75));
		display: flex;
		align-items: center;
		gap: 4px;
	}

	:global(.event-poster-icon) {
		font-size: 10px;
		flex-shrink: 0;
	}

	:global(.event-poster-title) {
		font-size: 8px;
		font-weight: 700;
		color: white;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		line-height: 1.2;
	}

	@keyframes bannerPulse {
		0%,
		100% {
			opacity: 1;
			transform: scale(1);
		}
		50% {
			opacity: 0.5;
			transform: scale(0.8);
		}
	}
</style>
