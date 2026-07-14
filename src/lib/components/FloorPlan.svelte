<script>
	import { onMount, createEventDispatcher } from 'svelte';
	import { FLOOR_NAMES, FLOOR_ROOMS, ROOM_COORDS, FLOOR_POLYGONS, BUILDING_FLOORS } from '$lib/indoor-data.js';

	const dispatch = createEventDispatcher();

	export let map = null;
	export let buildingName = 'Block 1';
	export let visible = false;

	let currentFloor = 'Ground Floor';
	let floorRooms = [];
	let floorPolygonLayerId = 'floor-plan-polygon';
	let roomMarkerLayerId = 'floor-room-markers';
	let roomLabelLayerId = 'floor-room-labels';
	let layersAdded = false;

	$: if (buildingName && visible) {
		const floors = FLOOR_ROOMS[buildingName];
		if (floors) {
			floorRooms = floors[currentFloor] || [];
		}
		if (map && map.isStyleLoaded()) {
			rebuildFloorLayers();
		}
	}

	function switchFloor(floorName) {
		currentFloor = floorName;
		const floors = FLOOR_ROOMS[buildingName];
		floorRooms = floors ? floors[floorName] || [] : [];
		if (map) rebuildFloorLayers();
	}

	function rebuildFloorLayers() {
		if (!map) return;
		removeFloorLayers();

		const polygon = FLOOR_POLYGONS[buildingName];
		if (!polygon) return;

		if (!map.getSource('floor-plan')) {
			map.addSource('floor-plan', {
				type: 'geojson',
				data: {
					type: 'Feature',
					properties: { floor: currentFloor, building: buildingName },
					geometry: {
						type: 'Polygon',
						coordinates: [[...polygon, polygon[0]]]
					}
				}
			});
		} else {
			map.getSource('floor-plan').setData({
				type: 'Feature',
				properties: { floor: currentFloor, building: buildingName },
				geometry: {
					type: 'Polygon',
					coordinates: [[...polygon, polygon[0]]]
				}
			});
		}

		if (!map.getLayer(floorPolygonLayerId)) {
			map.addLayer({
				id: floorPolygonLayerId,
				type: 'fill',
				source: 'floor-plan',
				paint: {
					'fill-color': '#073a60',
					'fill-opacity': 0.12,
					'fill-outline-color': '#073a60'
				}
			});
		}

		const roomFeatures = floorRooms
			.map((name) => {
				const coords = ROOM_COORDS[name];
				if (!coords) return null;
				return {
					type: 'Feature',
					properties: { name, floor: currentFloor },
					geometry: { type: 'Point', coordinates: coords }
				};
			})
			.filter(Boolean);

		if (!map.getSource('floor-rooms')) {
			map.addSource('floor-rooms', {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: roomFeatures }
			});
		} else {
			map.getSource('floor-rooms').setData({
				type: 'FeatureCollection',
				features: roomFeatures
			});
		}

		if (!map.getLayer(roomMarkerLayerId)) {
			map.addLayer({
				id: roomMarkerLayerId,
				type: 'circle',
				source: 'floor-rooms',
				paint: {
					'circle-radius': 6,
					'circle-color': '#073a60',
					'circle-opacity': 0.8,
					'circle-stroke-color': '#ffffff',
					'circle-stroke-width': 2
				}
			});
		}

		if (!map.getLayer(roomLabelLayerId)) {
			map.addLayer({
				id: roomLabelLayerId,
				type: 'symbol',
				source: 'floor-rooms',
				layout: {
					'text-field': ['get', 'name'],
					'text-size': 11,
					'text-offset': [0, 1.8],
					'text-anchor': 'bottom',
					'text-font': ['Open Sans Regular', 'Noto Sans Regular', 'Arial Unicode MS Regular']
				},
				paint: {
					'text-color': '#073a60',
					'text-halo-color': '#ffffff',
					'text-halo-width': 2,
					'text-halo-blur': 1,
					'text-opacity': 0.9
				}
			});
		}

		layersAdded = true;

		if (map.getLayer(roomLabelLayerId)) {
			map.moveLayer(roomLabelLayerId);
		}
	}

	function removeFloorLayers() {
		if (!map) return;

		[roomLabelLayerId, roomMarkerLayerId, floorPolygonLayerId].forEach((id) => {
			if (map.getLayer(id)) map.removeLayer(id);
		});
		if (map.getSource('floor-rooms')) map.removeSource('floor-rooms');
		if (map.getSource('floor-plan')) map.removeSource('floor-plan');

		layersAdded = false;
	}

	function handleRoomClick(e) {
		if (!map) return;
		const features = map.queryRenderedFeatures(e.point, { layers: [roomMarkerLayerId] });
		if (features.length > 0) {
			const name = features[0].properties.name;
			const coords = ROOM_COORDS[name];
			if (name && coords) {
				dispatch('selectRoom', { name, coords, floor: currentFloor, building: buildingName });
			}
		}
	}

	export function cleanup() {
		removeFloorLayers();
	}

	onMount(() => {
		if (map) {
			map.on('click', handleRoomClick);
		}
		return () => {
			if (map) {
				map.off('click', handleRoomClick);
			}
			cleanup();
		};
	});
</script>

{#if visible}
	<div class="floor-switcher">
		<div class="floor-switcher-header">
			<span class="floor-badge">{buildingName}</span>
			<span class="floor-label">{currentFloor}</span>
		</div>
		<div class="floor-buttons">
			{#each FLOOR_NAMES as name}
				<button
					class="floor-btn"
					class:active={name === currentFloor}
					on:click={() => switchFloor(name)}
				>
					{name === 'Ground Floor' ? 'G' : name.split(' ')[0]}
				</button>
			{/each}
		</div>
		<div class="floor-room-list">
			{#each floorRooms as room}
				<button
					class="room-chip"
					on:click={() => dispatch('selectRoom', { name: room, coords: ROOM_COORDS[room], floor: currentFloor, building: buildingName })}
				>
					{room}
				</button>
			{/each}
		</div>
	</div>
{/if}

<style>
	.floor-switcher {
		position: absolute;
		top: 80px;
		right: 10px;
		z-index: 900;
		background: rgba(255, 255, 255, 0.94);
		backdrop-filter: blur(18px);
		-webkit-backdrop-filter: blur(18px);
		border: 1px solid rgba(255, 255, 255, 0.6);
		border-radius: 14px;
		padding: 12px;
		box-shadow: 0 12px 35px rgba(0, 0, 0, 0.12);
		min-width: 120px;
		color: #073a60;
	}

	.floor-switcher-header {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin-bottom: 8px;
		padding-bottom: 8px;
		border-bottom: 1px solid rgba(7, 58, 96, 0.1);
	}

	.floor-badge {
		font-size: 10px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.5px;
		color: #64748b;
	}

	.floor-label {
		font-size: 13px;
		font-weight: 700;
		color: #073a60;
	}

	.floor-buttons {
		display: flex;
		gap: 4px;
		margin-bottom: 8px;
	}

	.floor-btn {
		flex: 1;
		padding: 6px 4px;
		border: 1px solid rgba(7, 58, 96, 0.15);
		border-radius: 8px;
		background: transparent;
		color: #073a60;
		font-size: 11px;
		font-weight: 700;
		cursor: pointer;
		transition: all 0.2s ease;
	}

	.floor-btn.active {
		background: #073a60;
		color: white;
		border-color: #073a60;
	}

	.floor-btn:hover:not(.active) {
		background: rgba(7, 58, 96, 0.06);
	}

	.floor-room-list {
		display: flex;
		flex-direction: column;
		gap: 4px;
		max-height: 180px;
		overflow-y: auto;
	}

	.floor-room-list::-webkit-scrollbar {
		width: 3px;
	}

	.floor-room-list::-webkit-scrollbar-thumb {
		background: rgba(0, 0, 0, 0.1);
		border-radius: 10px;
	}

	.room-chip {
		padding: 6px 8px;
		border: none;
		border-radius: 8px;
		background: rgba(7, 58, 96, 0.04);
		color: #334155;
		font-size: 11px;
		font-weight: 600;
		cursor: pointer;
		text-align: left;
		transition: all 0.2s ease;
	}

	.room-chip:hover {
		background: rgba(7, 58, 96, 0.1);
		color: #073a60;
		padding-left: 10px;
	}

	.room-chip:active {
		background: #073a60;
		color: white;
	}
</style>
