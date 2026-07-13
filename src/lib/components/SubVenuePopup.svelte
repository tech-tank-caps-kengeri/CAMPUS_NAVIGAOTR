<script>
	import { onMount, createEventDispatcher } from 'svelte';
	import { fade, slide } from 'svelte/transition';

	const dispatch = createEventDispatcher();

	export let blockName = '';
	export let subVenues = [];
	export let visible = false;
	export let highlightedVenue = '';
	export let onClose = () => {};

	let events = [];

	onMount(async () => {
		try {
			const res = await fetch('/api/events');
			if (res.ok) {
				events = await res.json();
			}
		} catch (err) {
			console.error('Error fetching events in SubVenuePopup:', err);
		}
	});

	// Matching events inside this block or subvenue
	$: activeEvents = events.filter((event) => {
		if (!event.venue) return false;
		const venueLower = event.venue.toLowerCase();
		const blockLower = blockName.toLowerCase();
		
		// If highlighted venue is selected, check if it matches the event venue specifically
		if (highlightedVenue) {
			const highlightLower = highlightedVenue.toLowerCase();
			return venueLower.includes(highlightLower) && 
			       (venueLower.includes(blockLower) || 
			        (blockLower.includes('devdan') && venueLower.includes('devdan')) || 
			        (blockLower.includes('devadan') && venueLower.includes('devdan')));
		}
		
		// Otherwise check if it matches the general block name
		if (blockLower === 'devdan block' || blockLower === 'devadan block') {
			return venueLower.includes('devdan') || venueLower.includes('devadan');
		}
		return venueLower.includes(blockLower);
	});

	// Structured floor definitions for blocks (e.g. Block 1)
	const blockFloors = {
		'Block 1': {
			'First Floor': ['Conference rooms', 'Accounts Office'],
			'Second Floor': ['Auditorium', 'MBA Library']
		},
		'Block 2': {
			'Ground Floor': ['IT Services'],
			'First Floor': ['SWO office'],
			'Third Floor': ['Seminar Hall'],
			'Fourth Floor': ['Seminar Hall']
		},
		'Block 3': {
			'Ground Floor': ['Health Center'],
			'First Floor': ['GD Room', 'CAPS office', 'Sports Department'],
			'Fourth Floor': ['Auditorium', 'Music Room', 'Amogha Hall']
		},
		'Block 4': {
			'Ground Floor': ['ATM', 'stationary shop', "Mingo's"],
			'First Floor': ['Lake view', "Nandhi's", 'Girls Hostel'],
			'Second Floor': ['South Canteen'],
			'Third Floor': ['Gym', 'Sports room'],
			'Fourth Floor': ['Library'],
			'Fifth Floor': ['Library']
		},
		'Block 5': {
			'Ground Floor': ['Happiness Hub'],
			'First Floor': ['Examination Office'],
			'Fourth Floor': ['Seminar Hall']
		},
		'Block 6': {
			'Fifth Floor': ['Engineering Labs']
		},
		'Architecture Block': {
			'First Floor': ['Seminar Hall']
		}
	};

	// Track expanded floors (Default all expanded)
	let expandedFloors = {
		'Ground Floor': true,
		'First Floor': true,
		'Second Floor': true,
		'Third Floor': true,
		'Fourth Floor': true,
		'Fifth Floor': true
	};

	function toggleFloor(floor) {
		expandedFloors[floor] = !expandedFloors[floor];
		expandedFloors = { ...expandedFloors }; // Trigger reactivity
	}

	function handleSelectVenue(venue) {
		dispatch('selectVenue', venue);
	}

	$: floors = blockFloors[blockName] || null;
</script>

{#if visible}
	<div class="popup-container" transition:fade={{ duration: 200 }}>
		<div class="popup-header">
			<h3>{blockName}</h3>
			<button class="close-btn" on:click={onClose}>×</button>
		</div>
		<div class="popup-content">
			<h4>Sub Venues</h4>

			{#if floors}
				<div class="floors-container">
					{#each Object.entries(floors) as [floorName, venues]}
						<div class="floor-section">
							<button class="floor-header" on:click={() => toggleFloor(floorName)}>
								<span>{floorName}</span>
								<span class="arrow">{expandedFloors[floorName] ? '▼' : '►'}</span>
							</button>
							{#if expandedFloors[floorName]}
								<ul transition:slide={{ duration: 200 }} class="floor-list">
									{#each venues as venue}
										<li
											class="navigable-venue"
											class:highlighted={venue.toLowerCase() === highlightedVenue.toLowerCase()}
											on:click={() => handleSelectVenue(venue)}
										>
											<div class="venue-info">
												<span class="nav-icon">📍</span>
												<span class="venue-name">{venue}</span>
											</div>
											{#if venue.toLowerCase() === highlightedVenue.toLowerCase()}
												<span class="highlight-badge">Selected</span>
											{/if}
										</li>
									{/each}
								</ul>
							{/if}
						</div>
					{/each}
				</div>
			{:else if subVenues.length === 0}
				<p class="empty">No sub-venues listed.</p>
			{:else}
				<ul class="flat-list">
					{#each subVenues as venue}
						<li
							class="navigable-venue"
							class:highlighted={venue.toLowerCase() === highlightedVenue.toLowerCase()}
							on:click={() => handleSelectVenue(venue)}
						>
							<div class="venue-info">
								<span class="nav-icon">📍</span>
								<span class="venue-name">{venue}</span>
							</div>
							{#if venue.toLowerCase() === highlightedVenue.toLowerCase()}
								<span class="highlight-badge">Selected</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}

			{#if activeEvents && activeEvents.length > 0}
				<div class="events-section">
					<div class="events-header-row">
						<h4>Events Here</h4>
						<span class="events-count">{activeEvents.length}</span>
					</div>
					<ul class="events-list">
						{#each activeEvents as event}
							<li class="event-item">
								<span class="event-icon">{event.domain || '📅'}</span>
								<div class="event-details">
									<div class="event-title">{event.title}</div>
									<div class="event-meta">{event.venue} • {event.date}</div>
								</div>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.popup-container {
		position: fixed;
		top: 20px;
		left: 480px; /* Side-by-side with the brand bar on desktop to prevent overlap */
		width: 280px;
		max-height: calc(100vh - 40px);
		overflow-y: auto;
		background-color: rgba(255, 255, 255, 0.94);
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		border: 1px solid rgba(255, 255, 255, 0.6);
		border-radius: 16px;
		padding: 16px;
		z-index: 2000;
		box-shadow: 0 12px 35px rgba(0, 0, 0, 0.15);
		color: #333;
		box-sizing: border-box;
		transition: all 0.3s ease;
	}

	.popup-container::-webkit-scrollbar {
		width: 4px;
	}

	.popup-container::-webkit-scrollbar-thumb {
		background: rgba(0, 0, 0, 0.12);
		border-radius: 10px;
	}

	@media (max-width: 900px) {
		.popup-container {
			top: 72px; /* Clean floating offset below brand bar */
			left: 12px;
			right: 12px;
			width: auto;
			max-width: 300px; /* Reduced overall drawer width on mobile */
			max-height: 50vh;
			border-radius: 14px;
			padding: 12px;
			box-shadow: 0 8px 30px rgba(0, 0, 0, 0.12);
		}

		h3 {
			font-size: 14px; /* Titles scale ~14-16px */
		}

		h4 {
			font-size: 10px; /* Section headers */
		}

		.floors-container {
			gap: 10px; /* Dropdown spacing slightly loosened up */
		}

		.floor-header {
			padding: 8px 12px; /* Increased inner padding slightly */
			font-size: 11px; /* Floor headers ~11-12px */
		}

		.navigable-venue {
			padding: 8px 12px; /* Increased inner padding slightly */
			font-size: 11px; /* Sub venue labels ~11px */
		}
	}

	@media (max-width: 768px) {
		.popup-container {
			top: auto;
			bottom: 80px;
			left: 50%;
			right: auto;
			transform: translateX(-50%);
			width: calc(100vw - 32px);
			max-width: 380px;
			max-height: 42vh;
			border-radius: 20px;
			background-color: rgba(255, 255, 255, 0.96);
			backdrop-filter: blur(20px);
			-webkit-backdrop-filter: blur(20px);
			box-shadow: 0 12px 40px rgba(0, 0, 0, 0.2);
			border: 1px solid rgba(255, 255, 255, 0.8);
			padding: 14px;
			z-index: 1800;
		}

		h3 {
			font-size: 15px;
		}

		h4 {
			font-size: 11px;
		}

		.floors-container {
			gap: 8px;
		}

		.floor-header {
			padding: 8px 12px;
			font-size: 12px;
		}

		.navigable-venue {
			padding: 8px 12px;
			font-size: 12px;
		}
	}

	.popup-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 10px;
		border-bottom: 1px solid rgba(0, 0, 0, 0.08);
		padding-bottom: 8px;
	}

	h3 {
		margin: 0;
		font-size: 1.1rem;
		font-weight: 700;
		color: #073a60;
	}

	h4 {
		margin: 0 0 10px 0;
		font-size: 0.8rem;
		color: #64748b;
		text-transform: uppercase;
		letter-spacing: 0.8px;
		font-weight: 700;
	}

	.close-btn {
		background: none;
		border: none;
		font-size: 1.5rem;
		line-height: 1;
		cursor: pointer;
		padding: 0;
		color: #64748b;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		transition: all 0.2s ease;
	}

	.close-btn:hover {
		color: #ef4444;
		background: rgba(239, 68, 68, 0.1);
	}

	.floors-container {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.floor-section {
		border: 1px solid rgba(7, 58, 96, 0.08);
		border-radius: 8px;
		overflow: hidden;
		background: rgba(255, 255, 255, 0.4);
	}

	.floor-header {
		width: 100%;
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 8px 10px;
		background: rgba(7, 58, 96, 0.04);
		border: none;
		cursor: pointer;
		font-weight: 700;
		font-size: 0.85rem;
		color: #073a60;
		text-align: left;
		transition: all 0.2s ease;
	}

	.floor-header:hover {
		background: rgba(7, 58, 96, 0.08);
	}

	.floor-header .arrow {
		font-size: 0.7rem;
		opacity: 0.6;
	}

	ul {
		list-style-type: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
	}

	.floor-list {
		background: rgba(255, 255, 255, 0.8);
	}

	.flat-list {
		gap: 4px;
	}

	.navigable-venue {
		padding: 8px 10px;
		border-bottom: 1px solid rgba(0, 0, 0, 0.03);
		font-size: 0.9rem;
		color: #334155;
		font-weight: 500;
		cursor: pointer;
		transition: all 0.2s ease;
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.navigable-venue:last-child {
		border-bottom: none;
	}

	.navigable-venue:hover {
		background: rgba(7, 58, 96, 0.05);
		color: #073a60;
		padding-left: 12px;
	}

	.venue-info {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.nav-icon {
		font-size: 0.95rem;
		opacity: 0.6;
		transition: transform 0.2s ease;
	}

	.navigable-venue:hover .nav-icon {
		transform: scale(1.2) translateY(-1px);
		opacity: 1;
	}

	.venue-name {
		transition: color 0.2s ease;
	}

	li.highlighted {
		background: rgba(7, 58, 96, 0.08);
		border-left: 3px solid #073a60;
		font-weight: 700;
		color: #073a60;
		padding-left: 10px;
		margin: 2px 0;
		border-radius: 2px;
		animation: pulseGlow 2s infinite ease-in-out;
	}

	li.highlighted .venue-name {
		color: #073a60;
		font-weight: 700;
	}

	@keyframes pulseGlow {
		0%,
		100% {
			background: rgba(7, 58, 96, 0.08);
		}
		50% {
			background: rgba(7, 58, 96, 0.16);
		}
	}

	.highlight-badge {
		font-size: 9px;
		background-color: #073a60;
		color: #ffffff;
		padding: 1px 5px;
		border-radius: 8px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.5px;
	}

	.empty {
		font-size: 0.9rem;
		color: #64748b;
		font-style: italic;
	}

	/* Events Styling */
	.events-section {
		margin-top: 16px;
		border-top: 1px dashed rgba(0, 0, 0, 0.12);
		padding-top: 14px;
	}

	.events-header-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 8px;
	}

	.events-header-row h4 {
		margin: 0;
	}

	.events-count {
		font-size: 11px;
		background: #6366f1;
		color: white;
		padding: 2px 6px;
		border-radius: 10px;
		font-weight: 700;
	}

	.events-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.event-item {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		background: rgba(99, 102, 241, 0.05);
		border: 1px solid rgba(99, 102, 241, 0.1);
		border-radius: 10px;
		padding: 10px;
		transition: all 0.2s ease;
	}

	.event-item:hover {
		background: rgba(99, 102, 241, 0.08);
		transform: translateY(-1px);
		box-shadow: 0 4px 12px rgba(99, 102, 241, 0.05);
	}

	.event-icon {
		font-size: 1.2rem;
		background: rgba(255, 255, 255, 0.9);
		padding: 4px;
		border-radius: 8px;
		box-shadow: 0 2px 5px rgba(0, 0, 0, 0.05);
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
	}

	.event-details {
		flex: 1;
		min-width: 0;
	}

	.event-title {
		font-size: 0.85rem;
		font-weight: 600;
		color: #1e293b;
		line-height: 1.3;
		margin-bottom: 2px;
		text-align: left;
	}

	.event-meta {
		font-size: 0.72rem;
		color: #64748b;
		font-weight: 500;
		text-align: left;
	}
</style>
