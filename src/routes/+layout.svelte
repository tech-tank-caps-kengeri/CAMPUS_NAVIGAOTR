<script>
	import { onMount } from 'svelte';

	let { children } = $props();

	onMount(() => {
		if ('serviceWorker' in navigator) {
			navigator.serviceWorker.register('/map-cache-sw.js').catch((error) => {
				console.warn('Map cache service worker registration failed:', error);
			});
		}
	});
</script>

<svelte:head>
	<link rel="icon" href="/caps-logo.png" />
</svelte:head>

{@render children()}
