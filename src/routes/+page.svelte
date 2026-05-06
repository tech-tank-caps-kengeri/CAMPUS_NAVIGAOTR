<script>
	import { onMount } from 'svelte';
	import Map from '$lib/components/Map.svelte';
	import EventsSidebar from '$lib/components/EventsSidebar.svelte';
	import SubVenuePopup from '$lib/components/SubVenuePopup.svelte';

	let mapComponent;

	// Sub-venue popup state
	let showSubVenuePopup = false;
	let selectedBlockName = '';
	let currentSubVenues = [];

	// Navigation state
	let isNavigating = false;
	let isManualLocation = false;
	let currentDestinationName = '';
	let arrivalInfo = null;

	// Whitelist of blocks allowed to show the popup
	const allowedBlocks = [
		'Block 1',
		'Block 2',
		'Block 3',
		'Block 4',
		'Devadan Block',
		'Block 5',
		'Block 6',
		'Architecture Block'
	];

	// Dummy data for blocks
	const SubVenues = {
		'Block 1': ['Auditorium', 'MBA Library', 'Admissions Office'],
		'Block 2': ['Seminar Hall', "Dean's Office", 'Faculty Cabins'],
		'Block 3': ['Auditorium', 'Health Center'],
		'Block 4': ['Library', 'South Canteen', 'Stationery Shop', 'Gym'],
		'Block 5': ['Incubation Cell', 'LG Labs', 'Centre of Excellence'],
		'Block 6': ['Physics Lab', 'Mech Labs'],
		'Architecture Block': ['Design Studio', 'Model Making Room', 'Crystal Block']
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

	function handleBlockSelection(event) {
		const { name } = event.detail;

		// Checking if the location is in the allowed list for idsplaying sub venue pop up
		const isAllowed = allowedBlocks.some((b) => b.toLowerCase() === name.toLowerCase());

		if (isAllowed) {
			selectedBlockName = name;
			currentSubVenues = getSubVenues(name);
			showSubVenuePopup = true;
		} else {
			showSubVenuePopup = false;
		}
	}

	function closeSubVenuePopup() {
		showSubVenuePopup = false;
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
			<span>Centre for Academic and Professional Support</span>
		</div>
	</header>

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
		onStopNavigation={handleStopNavigation}
	/>
	<SubVenuePopup
		visible={showSubVenuePopup}
		blockName={selectedBlockName}
		subVenues={currentSubVenues}
		onClose={closeSubVenuePopup}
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
		gap: 14px;
		width: min(420px, calc(100vw - 440px));
		min-width: 320px;
		box-sizing: border-box;
		padding: 12px 16px;
		border: 1px solid rgba(255, 255, 255, 0.34);
		border-radius: 8px;
		background: rgba(255, 255, 255, 0.92);
		box-shadow: 0 18px 45px rgba(0, 0, 0, 0.18);
		backdrop-filter: blur(18px);
		-webkit-backdrop-filter: blur(18px);
		color: #073a60;
	}

	.brand-bar img {
		width: 170px;
		max-width: 46%;
		height: auto;
		object-fit: contain;
		display: block;
	}

	.brand-copy {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
		border-left: 1px solid rgba(7, 58, 96, 0.18);
		padding-left: 14px;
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
			width: calc(100vw - 40px);
			min-width: 0;
			right: 20px;
		}
	}

	@media (max-width: 520px) {
		.brand-bar {
			top: 12px;
			left: 12px;
			right: 12px;
			width: calc(100vw - 24px);
			padding: 10px 12px;
			gap: 10px;
		}

		.brand-bar img {
			width: 124px;
			max-width: 44%;
		}

		.brand-copy {
			padding-left: 10px;
		}

		.brand-copy strong {
			font-size: 15px;
		}

		.brand-copy span {
			font-size: 10px;
		}
	}
</style>
