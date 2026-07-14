<script>
	import Map from '$lib/components/Map.svelte';
</script>

<svelte:head>
	<title>Campus Map</title>
	<meta name="description" content="Full-screen campus map" />
</svelte:head>

<Map />

<style>
	:global(body) {
		margin: 0;
		padding: 0;
		overflow: hidden;
	}

	:global(html),
	:global(body),
	:global(#svelte) {
		width: 100%;
		height: 100%;
	}
</style>
