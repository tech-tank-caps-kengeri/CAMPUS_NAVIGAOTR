<script>
	import { createEventDispatcher } from 'svelte';
	import { eventMatchesQuery } from '$lib/event-utils.js';
	const dispatch = createEventDispatcher();

	let searchQuery = '';
	let isFocused = false;
	let isHovered = false;
	export let isSearchActive = false;
	export let sidebarMinimized = false;
	export let sidebarHovered = false;
	export let searchableItems = []; // Passed from +page.svelte
	export let isNavigating = false;
	export let onCollapseSidebar = () => {}; // Close other panels (e.g. Campus Hub) when search opens
	export let externalBlurToken = 0; // Bump to force-close the dropdown from outside

	let prevBlurToken = 0;
	$: if (externalBlurToken !== prevBlurToken) {
		prevBlurToken = externalBlurToken;
		isFocused = false;
		if (inputElement) inputElement.blur();
	}

	let windowWidth = 1000;
	$: isMobile = windowWidth <= 768;

	let filteredItems = [];
	let inputElement;

	$: isSearchActive = isFocused || isHovered;
	$: isSearchInvisible = isNavigating || (isMobile && !sidebarMinimized);

	function getCategory(item) {
		if (item.type === 'event') return 'event';
		if (item.type === 'subvenue') return 'venue';

		const name = item.name.toLowerCase();
		if (
			name.includes('ground') ||
			name.includes('court') ||
			name.includes('track') ||
			name.includes('field') ||
			name.includes('sports')
		) {
			return 'sports';
		}
		if (name.includes('pond') || name.includes('lake') || name.includes('fountain')) {
			return 'water';
		}
		if (
			name.includes('canteen') ||
			name.includes('nandhi') ||
			name.includes('cafe') ||
			name.includes('cafeteria') ||
			name.includes('bakery')
		) {
			return 'food';
		}
		if (name.includes('gate')) {
			return 'gate';
		}
		return 'block';
	}

	$: {
		if (searchQuery.trim() === '') {
			filteredItems = [];
		} else {
			const query = searchQuery.toLowerCase().trim();
			filteredItems = searchableItems
				.filter((item) => {
					if (item.type === 'event') {
						return eventMatchesQuery(item.event, searchQuery);
					}
					const nameMatch = item.name.toLowerCase().includes(query);
					const parentMatch = item.parentBlock && item.parentBlock.toLowerCase().includes(query);
					return nameMatch || parentMatch;
				})
				.slice(0, 6); // Keep it clean and compact
		}
	}

	function handleSearch() {
		dispatch('search', searchQuery);
	}

	function handleKeydown(e) {
		if (e.key === 'Enter') {
			e.preventDefault();
			if (filteredItems.length > 0) {
				selectItem(filteredItems[0]);
				return;
			}
			handleSearch();
		}
	}

	function selectItem(item) {
		searchQuery = item.name;
		dispatch('selectItem', item);
		isFocused = false; // Collapse dropdown on select
	}

	function handleContainerClick(e) {
		// On mobile/desktop, clicking anywhere on the collapsed container focuses the input to expand it
		if (!isFocused && inputElement) {
			inputElement.focus();
		}
	}

	function handleSearchClick(e) {
		if (!isFocused && inputElement) {
			inputElement.focus();
			e.stopPropagation();
			return;
		}
		handleSearch();
	}

	function getIcon(item) {
		if (item.type === 'event') return '📅';
		if (item.type === 'building') {
			if (item.name.toLowerCase().includes('pond')) return '⛲';
			if (item.name.toLowerCase().includes('ground') || item.name.toLowerCase().includes('court'))
				return '⚽';
			return '🏫';
		}

		const name = item.name.toLowerCase();
		if (name.includes('library')) return '📚';
		if (name.includes('auditorium') || name.includes('hall')) return '🎭';
		if (name.includes('canteen') || name.includes('nandhi')) return '🍔';
		if (name.includes('lab')) return '🔬';
		if (name.includes('gym')) return '🏋️';
		if (name.includes('office')) return '💼';
		if (name.includes('shop') || name.includes('stationery')) return '🛒';
		if (name.includes('studio')) return '🎨';
		if (name.includes('room') || name.includes('cabins')) return '🚪';
		return '📍';
	}
</script>

<svelte:window bind:innerWidth={windowWidth} />

<div
	class="search-container"
	class:focused={isFocused}
	class:sidebar-minimized={sidebarMinimized}
	class:invisible={isSearchInvisible}
	on:mouseenter={() => (isHovered = true)}
	on:mouseleave={() => (isHovered = false)}
	on:click={handleContainerClick}
>
	<div class="search-input-row">
		<input
			bind:this={inputElement}
			type="text"
			bind:value={searchQuery}
			placeholder="Search places, events…"
			on:focus={() => {
				isFocused = true;
				onCollapseSidebar();
			}}
			on:blur={() => (isFocused = false)}
			on:keydown={handleKeydown}
		/>
		{#if searchQuery.trim() !== ''}
			<button class="clear-btn" on:click|stopPropagation={() => (searchQuery = '')} aria-label="Clear search">
				<span class="icon">×</span>
			</button>
		{/if}
		<button class="search-btn" on:click={handleSearchClick} aria-label="Search">
			<span class="icon">🔍</span>
		</button>
	</div>

	{#if isFocused && filteredItems.length > 0}
		<div class="search-dropdown">
			{#each filteredItems as item}
				<div class="search-item" on:mousedown|preventDefault={() => selectItem(item)}>
					<span class="search-item-icon">{getIcon(item)}</span>
					<div class="search-item-info">
						<span class="search-item-name">{item.name}</span>
						{#if item.type === 'subvenue'}
							<span class="search-item-parent">in {item.parentBlock}</span>
						{:else if item.type === 'event' && item.parentBlock}
							<span class="search-item-parent">at {item.parentBlock}</span>
						{/if}
					</div>
					<span class="search-item-badge badge-{getCategory(item)}">
						{getCategory(item)}
					</span>
				</div>
			{/each}
		</div>
	{:else if isFocused && searchQuery.trim() === '' && searchableItems.length > 0}
		<div class="search-dropdown quick-links">
			<div class="quick-links-header">Suggested Places</div>
			{#each searchableItems.filter((i) => i.type === 'building').slice(0, 4) as item}
				<div class="search-item" on:mousedown|preventDefault={() => selectItem(item)}>
					<span class="search-item-icon">{getIcon(item)}</span>
					<div class="search-item-info">
						<span class="search-item-name">{item.name}</span>
					</div>
					<span class="search-item-badge badge-{getCategory(item)}">
						{getCategory(item)}
					</span>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.search-container {
		position: fixed;
		top: 20px;
		right: 420px; /* Positioned to the left of the expanded sidebar (20px + 380px + 20px) by default */
		left: auto;
		transform: none;
		z-index: 1500;
		display: flex;
		flex-direction: column;
		background: rgba(255, 255, 255, 0.85);
		backdrop-filter: blur(20px);
		-webkit-backdrop-filter: blur(20px);
		border: 1px solid rgba(255, 255, 255, 0.3);
		border-radius: 24px;
		padding: 4px;
		width: 48px; /* Compact pill by default */
		height: 48px;
		box-sizing: border-box;

		box-shadow: 0 8px 32px rgba(0, 0, 0, 0.15);
		transition: all 0.5s cubic-bezier(0.25, 1, 0.5, 1);
		overflow: hidden; /* Keeps content clean while collapsed */
	}

	.search-container.sidebar-minimized {
		right: 220px; /* Positioned to the left of the minimized sidebar (60px + 140px + 20px) */
	}

	.search-container.invisible {
		opacity: 0;
		pointer-events: none;
		transform: translateY(-10px);
	}

	.search-input-row {
		display: flex;
		align-items: center;
		width: 100%;
		height: 100%;
	}

	input {
		flex: 1;
		border: none;
		outline: none;
		background: transparent;
		font-size: 16px;
		color: #334155;
		font-weight: 500;
		font-family: inherit;
		width: 0;
		opacity: 0;
		transition: all 0.4s cubic-bezier(0.25, 1, 0.5, 1);
	}

	input::placeholder {
		color: #94a3b8;
		transition: opacity 0.3s ease;
	}

	.search-container.focused input::placeholder {
		opacity: 0.6;
	}

	.clear-btn {
		background: transparent;
		border: none;
		cursor: pointer;
		font-size: 20px;
		color: #94a3b8;
		padding: 4px 8px;
		display: flex;
		align-items: center;
		justify-content: center;
		transition: color 0.2s ease;
	}

	.clear-btn:hover {
		color: #475569;
	}

	.search-btn {
		background: transparent;
		border: none;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 8px;
		border-radius: 50%;
		font-size: 18px;
		transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
	}

	.search-btn:hover {
		transform: scale(1.15) rotate(5deg);
		background: rgba(0, 0, 0, 0.05);
	}

	/* Autocomplete Dropdown */
	.search-dropdown {
		position: absolute;
		top: calc(100% + 8px);
		left: 0;
		right: 0;
		background: rgba(255, 255, 255, 0.96);
		backdrop-filter: blur(24px);
		-webkit-backdrop-filter: blur(24px);
		border: 1px solid rgba(255, 255, 255, 0.5);
		border-radius: 16px;
		box-shadow: 0 12px 40px rgba(0, 0, 0, 0.15);
		max-height: 320px;
		overflow-y: auto;
		z-index: 2000;
		padding: 6px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		animation: slideDown 0.3s cubic-bezier(0.16, 1, 0.3, 1);
	}

	@keyframes slideDown {
		from {
			opacity: 0;
			transform: translateY(-8px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@keyframes slideUp {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	.quick-links-header {
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		color: #64748b;
		padding: 6px 12px 2px;
		letter-spacing: 0.8px;
	}

	.search-item {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 8px 12px;
		border-radius: 10px;
		cursor: pointer;
		transition: all 0.2s ease;
		background: transparent;
		text-align: left;
	}

	.search-item:hover {
		background: rgba(7, 58, 96, 0.06);
	}

	.search-item-icon {
		font-size: 18px;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border-radius: 8px;
		background: rgba(7, 58, 96, 0.05);
	}

	.search-item-info {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}

	.search-item-name {
		font-size: 14px;
		font-weight: 600;
		color: #1e293b;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.search-item-parent {
		font-size: 11px;
		color: #64748b;
		font-weight: 500;
	}

	.search-item-badge {
		font-size: 10px;
		font-weight: 700;
		text-transform: uppercase;
		padding: 2px 8px;
		border-radius: 6px;
		letter-spacing: 0.5px;
		transition: all 0.2s ease;
	}

	.search-item-badge.badge-venue {
		background: rgba(0, 170, 255, 0.1);
		color: #0088cc;
	}

	.search-item-badge.badge-sports {
		background: rgba(16, 185, 129, 0.1);
		color: #10b981;
	}

	.search-item-badge.badge-water {
		background: rgba(6, 182, 212, 0.1);
		color: #06b6d4;
	}

	.search-item-badge.badge-food {
		background: rgba(245, 158, 11, 0.1);
		color: #f59e0b;
	}

	.search-item-badge.badge-gate {
		background: rgba(100, 116, 139, 0.15);
		color: #64748b;
	}

	.search-item-badge.badge-block {
		background: rgba(99, 102, 241, 0.1);
		color: #6366f1;
	}

	.search-item-badge.badge-event {
		background: rgba(244, 63, 94, 0.12);
		color: #e11d48;
	}

	.search-dropdown::-webkit-scrollbar {
		width: 6px;
	}

	.search-dropdown::-webkit-scrollbar-track {
		background: transparent;
	}

	.search-dropdown::-webkit-scrollbar-thumb {
		background: rgba(0, 0, 0, 0.1);
		border-radius: 10px;
	}

	.search-dropdown::-webkit-scrollbar-thumb:hover {
		background: rgba(0, 0, 0, 0.2);
	}

	/* Responsive Media Queries */
	@media (min-width: 769px) {
		/* Smooth Expansion on Hover or Focus - Desktop Only */
		.search-container:hover,
		.search-container.focused {
			width: 320px; /* Expands smoothly towards the left */
			padding: 4px 6px 4px 16px;
			background: rgba(255, 255, 255, 0.95);
			box-shadow: 0 12px 40px rgba(0, 0, 0, 0.2);
			transform: translateY(-2px);
			overflow: visible; /* Allow absolute items to show */
		}

		.search-container:hover input,
		.search-container.focused input {
			width: 100%;
			opacity: 1;
			padding-right: 8px;
		}
	}

	@media (max-width: 768px) {
		.search-container {
			top: auto;
			bottom: calc(16px + env(safe-area-inset-bottom, 0px));
			left: 166px; /* Spaced perfectly next to new minimized Campus Hub (16px + 140px + 10px = 166px) */
			right: auto;
			transform: none;
			width: 40px; /* Reduced by ~15% for compact mobile view */
			height: 40px;
			border-radius: 20px;
			overflow: hidden;
			background: rgba(255, 255, 255, 0.95);
			box-shadow: 0 4px 15px rgba(0, 0, 0, 0.12); /* Clean, matching shadow */
			border: 1px solid rgba(255, 255, 255, 0.4);
			padding: 0;
			display: flex;
			flex-direction: column;
			box-sizing: border-box;
			transition: all 0.4s cubic-bezier(0.25, 1, 0.5, 1);
		}

		.search-btn {
			width: 40px;
			height: 40px;
			padding: 0;
			font-size: 16px;
		}

		/* When focused/active, expand to cover the bottom screen width beautifully */
		.search-container.focused {
			left: 16px;
			width: calc(100vw - 32px); /* Centered with 16px margin on each side */
			height: 40px;
			bottom: calc(16px + env(safe-area-inset-bottom, 0px));
			border-radius: 20px;
			padding: 0 4px 0 12px;
			overflow: visible;
			background: rgba(255, 255, 255, 0.98);
			box-shadow: 0 12px 40px rgba(0, 0, 0, 0.2);
			transform: translateY(-2px);
		}

		.search-container.focused input {
			width: 100%;
			opacity: 1;
			font-size: 14px;
			padding-right: 8px;
		}

		/* Search item text scaling on mobile */
		.search-item-name {
			font-size: 12px; /* Titles ~12-13px */
		}

		.search-item-parent {
			font-size: 10px; /* Sub-labels */
		}

		.search-item-badge {
			font-size: 8px; /* Badges */
			padding: 1px 6px;
		}

		.quick-links-header {
			font-size: 9px;
			padding: 4px 8px 1px;
		}

		/* Suggestions/Results dropdown should float ABOVE the input on mobile */
		.search-dropdown {
			bottom: calc(100% + 8px);
			top: auto;
			max-height: 240px;
			border-radius: 16px;
			box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.15);
			animation: slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1);
		}
	}
</style>
