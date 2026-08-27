<script>
	import { getEventPoc, getEventTelUri, hasEventPoc } from '$lib/event-utils.js';

	export let event = null;
	/** Smaller pill for tight layouts */
	export let compact = false;

	$: poc = getEventPoc(event);
	$: telUri = getEventTelUri(event);
</script>

{#if hasEventPoc(event)}
	<a
		class="poc-call-btn"
		class:compact
		href={telUri}
		on:click|stopPropagation
		aria-label={`Call ${poc.name || 'event contact'} at ${poc.phone}`}
	>
		<span class="poc-call-icon" aria-hidden="true">📞</span>
		<span class="poc-call-label">
			{#if compact}
				Call
			{:else}
				Call {poc.name || 'POC'}
			{/if}
		</span>
		{#if !compact && poc.phone}
			<span class="poc-call-phone">{poc.phone}</span>
		{/if}
	</a>
{/if}

<style>
	.poc-call-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 8px 12px;
		border-radius: 999px;
		background: #ecfdf5;
		border: 1px solid #a7f3d0;
		color: #047857;
		font-size: 12px;
		font-weight: 700;
		text-decoration: none;
		transition: all 0.2s ease;
		flex-shrink: 0;
		max-width: 100%;
		box-sizing: border-box;
	}

	.poc-call-btn:hover {
		background: #d1fae5;
		transform: translateY(-1px);
	}

	.poc-call-btn:active {
		transform: scale(0.98);
	}

	.poc-call-btn.compact {
		padding: 6px 10px;
		font-size: 11px;
	}

	.poc-call-icon {
		font-size: 14px;
		line-height: 1;
	}

	.poc-call-label {
		white-space: nowrap;
	}

	.poc-call-phone {
		font-size: 11px;
		font-weight: 600;
		color: #059669;
		opacity: 0.9;
		white-space: nowrap;
	}

	@media (max-width: 768px) {
		.poc-call-btn:not(.compact) .poc-call-phone {
			display: none;
		}
	}
</style>
