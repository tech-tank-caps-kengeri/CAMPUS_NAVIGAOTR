<script>
	import { onMount } from 'svelte';
	import Map from '$lib/components/Map.svelte';
	import EventsSidebar from '$lib/components/EventsSidebar.svelte';
	import SubVenuePopup from '$lib/components/SubVenuePopup.svelte';
	import SearchBar from '$lib/components/SearchBar.svelte';

	let mapComponent;

	// Sub-venue popup state
	let showSubVenuePopup = false;
	let selectedBlockName = '';
	let currentSubVenues = [];
	let searchableItems = [];
	let highlightedVenue = '';

	// Navigation state
	let isNavigating = false;
	let isManualLocation = false;
	let currentDestinationName = '';
	let arrivalInfo = null;
	let sidebarMinimized = false;
	let sidebarHovered = false;

	// Whitelist of blocks allowed to show the popup
	const allowedBlocks = [
		'Block 1',
		'Block 2',
		'Block 3',
		'Block 4',
		'Devadan Block',
		'Block 5',
		'Block 6',
		'Architecture Block',
		'Devdan Block',
		'KNS / Bandstand',
		'CCD'
	];

	// Dummy data for blocks
	const SubVenues = {
		'Block 1': [
			'Auditorium',
			'Library',
			'Accounts Office',
			'Conference rooms'
			//'Chemistry Lab'
		],
		'Block 2': [
			'Seminar Hall',
			'Seminar Hall',
			'IT Services',
			//"Dean's Office",
			//'Faculty Cabins',
			'SWO Office'
			//'Electronics Lab'
		],
		'Block 3': [
			'Auditorium',
			'Health Center',
			'CAPS Office',
			//'Electric Lab',
			//'Placement Office',
			'GD Room',
			'Sports Department',
			'Music Room',
			'Amogha Hall'
		],
		'Block 4': [
			'Library',
			'South Canteen',
			"Nandhi's",
			'Lake View',
			'Stationery Shop',
			'Gym',
			'Dance Studio',
			'Sports Room',
			"Mingo's",
			'stationary shop',
			'Girls Hostel',
			'ATM'
		],
		'Block 5': [
			//'Incubation Cell',
			//'LG Labs',
			'Centre of Excellence',
			'Happiness Hub',
			'Examination Office',
			'Seminar Hall'
		],
		'Block 6': ['Physics Lab', 'Mech Labs', 'Civil Lab', 'Engineering Labs'],
		'Architecture Block': ['Design Studio', 'Model Making Room', 'Crystal Block', 'Seminar Hall'],
		'Devdan Block': ['Auditorium'],
		'KNS / Bandstand': ['KNS Bakes & Treats', 'Bandstand Seating'],
		CCD: ['Coffee & Beverages'],
		'Amphitheatre 1': ['Amphitheatre 1']
	};

	function getSubVenues(blockName) {
		// Return specific venues if defined
		return SubVenues[blockName];
	}

	function handleNavigation(coords, locationName) {
		if (mapComponent && coords) {
			console.log('Navigating to:', locationName, coords);
			currentDestinationName = locationName;
			mapComponent.navigateTo(coords, locationName);
		}
	}

	function handleNavigationStart(event) {
		isNavigating = true;
		if (event.detail && event.detail.name) {
			currentDestinationName = event.detail.name;
		}
	}

	function handleNavigationEnd() {
		isNavigating = false;
		currentDestinationName = '';
	}

	function handleArrival(e) {
		arrivalInfo = { name: e.detail.destinationName };
	}

	function handleStopNavigation() {
		if (mapComponent) mapComponent.stopNavigation();
	}

	function handleRecenter() {
		if (mapComponent) mapComponent.handleRecenter();
	}

	onMount(async () => {
		try {
			const res = await fetch('/map_main.geojson');
			const data = await res.json();

			// Extract places from geojson
			const geojsonItems = data.features
				.filter((f) => f.properties && f.properties.name)
				.map((f) => {
					let coords = null;
					const dest = f.properties.destination;

					if (dest) {
						try {
							const parsedDest = typeof dest === 'string' ? JSON.parse(dest) : dest;
							if (Array.isArray(parsedDest) && parsedDest.length >= 2) {
								coords = [Number(parsedDest[0]), Number(parsedDest[1])];
							}
						} catch (err) {
							console.warn('Error parsing destination:', err);
						}
					}

					if (!coords && f.geometry) {
						if (f.geometry.type === 'Point') {
							coords = f.geometry.coordinates;
						} else if (f.geometry.type === 'Polygon') {
							const coordinates = f.geometry.coordinates[0];
							const firstCoord = coordinates[0];
							coords = Array.isArray(firstCoord) ? firstCoord.slice(0, 2) : firstCoord;
						}
					}

					return {
						name: f.properties.name,
						type: 'building',
						coordinates: coords,
						properties: f.properties
					};
				})
				.filter((item) => item.coordinates !== null);

			// Create sub-venues items
			const subVenueItems = [];
			Object.entries(SubVenues).forEach(([blockName, venues]) => {
				const parentBlock = geojsonItems.find(
					(item) => item.name.toLowerCase() === blockName.toLowerCase()
				);
				const coords = parentBlock ? parentBlock.coordinates : null;

				venues.forEach((venueName) => {
					subVenueItems.push({
						name: venueName,
						type: 'subvenue',
						parentBlock: blockName,
						coordinates: coords
					});
				});
			});

			searchableItems = [...geojsonItems, ...subVenueItems];
		} catch (err) {
			console.error('Error loading geojson for search:', err);
		}
	});

	function handleSelectItem(event) {
		const item = event.detail;
		if (!item || !item.coordinates) return;

		console.log('Selected item from search:', item);

		// Focus the map on coordinates
		if (mapComponent && mapComponent.focusOnLocation) {
			mapComponent.focusOnLocation(item.coordinates, item.name);
		} else if (mapComponent && mapComponent.navigateTo) {
			mapComponent.navigateTo(item.coordinates, item.name);
		}

		// Handle sub-venue and popup display
		if (item.type === 'subvenue') {
			selectedBlockName = item.parentBlock;
			currentSubVenues = getSubVenues(item.parentBlock) || [];
			highlightedVenue = item.name;
			showSubVenuePopup = true;
		} else {
			// It's a building
			const isAllowed = allowedBlocks.some((b) => b.toLowerCase() === item.name.toLowerCase());
			if (isAllowed) {
				selectedBlockName = item.name;
				currentSubVenues = getSubVenues(item.name) || [];
				highlightedVenue = '';
				showSubVenuePopup = true;
			} else {
				showSubVenuePopup = false;
				highlightedVenue = '';
			}
		}
	}

	function handleBlockSelection(event) {
		const { name } = event.detail;

		// Checking if the location is in the allowed list for idsplaying sub venue pop up
		const isAllowed = allowedBlocks.some((b) => b.toLowerCase() === name.toLowerCase());

		if (isAllowed) {
			selectedBlockName = name;
			currentSubVenues = getSubVenues(name);
			highlightedVenue = ''; // Clear highlight on manual map click
			showSubVenuePopup = true;
		} else {
			showSubVenuePopup = false;
		}
	}

	function closeSubVenuePopup() {
		showSubVenuePopup = false;
		highlightedVenue = ''; // Clear highlight
	}

	function handleSelectVenue(venueName) {
		const parentBlock = searchableItems.find(
			(item) =>
				item.name.toLowerCase() === selectedBlockName.toLowerCase() && item.type === 'building'
		);
		const coords = parentBlock ? parentBlock.coordinates : null;

		if (coords) {
			handleNavigation(coords, venueName);
			highlightedVenue = venueName;
		}
	}

	function handleSelectEvent(event) {
		const { coordinates, venue, title } = event.detail;
		if (mapComponent && coordinates) {
			mapComponent.focusOnEvent(coordinates, venue, title);
		}
	}
</script>

<svelte:head>
	<title>CAPS Campus Navigator</title>
	<meta name="description" content="Navigate the campus with CAPS support" />
</svelte:head>

<div class="app-container">
	<header class="brand-bar" aria-label="CAPS branding">
		<img src="/caps-logo.png" alt="CAPS - Centre for Academic and Professional Support" />
		<div class="brand-copy">
			<strong>Campus Navigator</strong>
			<!--<span>Centre for Academic and Professional Support</span>-->
		</div>
	</header>

	<SearchBar
		{sidebarMinimized}
		{sidebarHovered}
		{searchableItems}
		{isNavigating}
		on:selectItem={handleSelectItem}
		on:search={(e) => console.log('Search:', e.detail)}
	/>

	<Map
		bind:this={mapComponent}
		bind:isNavigating
		bind:isManualLocation
		on:selectBuilding={handleBlockSelection}
		on:navigationStart={handleNavigationStart}
		on:navigationEnd={handleNavigationEnd}
		on:arrival={handleArrival}
	/>
	<EventsSidebar
		onNavigate={handleNavigation}
		{isNavigating}
		destinationName={currentDestinationName}
		bind:arrivalInfo
		bind:isMinimized={sidebarMinimized}
		bind:isHovered={sidebarHovered}
		onStopNavigation={handleStopNavigation}
		on:selectEvent={handleSelectEvent}
	/>
	<SubVenuePopup
		visible={showSubVenuePopup}
		blockName={selectedBlockName}
		subVenues={currentSubVenues}
		{highlightedVenue}
		onClose={closeSubVenuePopup}
		on:selectVenue={(e) => handleSelectVenue(e.detail)}
	/>
</div>

<style>
	:global(body) {
		margin: 0;
		padding: 0;
		overflow: hidden;
	}

	.app-container {
		position: relative;
		width: 100vw;
		height: 100vh;
		overflow: hidden;
	}

	.brand-bar {
		position: fixed;
		top: 20px;
		left: 20px;
		z-index: 1300;
		display: flex;
		align-items: center;
		gap: 12px;
		width: auto;
		max-width: min(440px, calc(100vw - 460px));
		min-width: fit-content;
		box-sizing: border-box;
		padding: 10px 14px;
		border: 1px solid rgba(255, 255, 255, 0.34);
		border-radius: 12px;
		background: rgba(255, 255, 255, 0.94);
		box-shadow: 0 12px 35px rgba(0, 0, 0, 0.15);
		backdrop-filter: blur(18px);
		-webkit-backdrop-filter: blur(18px);
		color: #073a60;
		transition: all 0.3s ease;
	}

	.brand-bar img {
		height: 32px; /* Set height instead of width to prevent stretching */
		width: auto;
		object-fit: contain;
		display: block;
	}

	.brand-copy {
		display: flex;
		flex-direction: column;
		gap: 0px;
		min-width: 0;
		border-left: 1px solid rgba(7, 58, 96, 0.15);
		padding-left: 12px;
		flex-shrink: 1;
	}

	.brand-copy strong {
		font-size: 17px;
		line-height: 1.15;
		color: #073a60;
	}

	.brand-copy span {
		font-size: 12px;
		line-height: 1.25;
		color: #476a9d;
		font-weight: 700;
	}

	@media (max-width: 900px) {
		.brand-bar {
			max-width: calc(100vw - 80px); /* Leave space for map controls */
			min-width: 0;
		}
	}

	@media (max-width: 768px) {
		.brand-bar {
			top: 12px;
			left: 12px;
			max-width: calc(100vw - 70px);
			padding: 6px 10px; /* Reduced padding for compact mobile height */
			gap: 8px;
		}

		.brand-bar img {
			height: 22px; /* Prevent stretched logos on mobile */
			width: auto;
		}

		.brand-copy {
			padding-left: 8px;
		}

		.brand-copy strong {
			font-size: 13px; /* Slightly reduced font size for Campus Navigator heading */
		}

		.brand-copy span {
			font-size: 8px;
		}
	}
</style>
