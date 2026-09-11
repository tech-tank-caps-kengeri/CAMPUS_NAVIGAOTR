<script>
	import { getAllEventPocs, getEventTelUri, hasEventPoc } from '$lib/event-utils.js';

	export let event = null;
	/** Quieter contact rows for cards */
	export let compact = false;
	/** Only show the first contact (keeps dense lists readable) */
	export let primaryOnly = false;

	$: allPocs = getAllEventPocs(event);
	$: pocs = primaryOnly ? allPocs.slice(0, 1) : allPocs;
</script>

{#if hasEventPoc(event)}
	<div class="poc-list" class:compact role="group" aria-label="Event contacts">
		{#each pocs as poc}
			<a
				class="poc-row"
				class:compact
				href={getEventTelUri(poc.phone)}
				on:click|stopPropagation
				aria-label={`Call ${poc.role}${poc.name ? ` ${poc.name}` : ''} at ${poc.phone}`}
			>
				<span class="poc-role">{compact ? poc.shortRole : poc.role}</span>
				<span class="poc-name">{poc.name || 'Contact'}</span>
				<span class="poc-call">Call</span>
			</a>
		{/each}
	</div>
{/if}

<style>
	.poc-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
		width: 100%;
		min-width: 0;
	}

	.poc-list.compact {
		gap: 0;
		border-top: 1px solid rgba(15, 23, 42, 0.06);
		padding-top: 6px;
		margin-top: 2px;
	}

	.poc-row {
		display: grid;
		grid-template-columns: auto 1fr auto;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-radius: 10px;
		background: rgba(15, 23, 42, 0.03);
		border: 1px solid rgba(15, 23, 42, 0.06);
		color: #334155;
		text-decoration: none;
		min-width: 0;
		-webkit-tap-highlight-color: transparent;
	}

	.poc-row:active {
		background: rgba(16, 185, 129, 0.12);
	}

	.poc-row.compact {
		padding: 7px 0;
		background: transparent;
		border: none;
		border-radius: 0;
		border-bottom: 1px solid rgba(15, 23, 42, 0.05);
		gap: 8px;
		grid-template-columns: 3.4rem 1fr auto;
		min-height: 36px;
	}

	.poc-row.compact:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}

	.poc-row.compact:active {
		background: transparent;
	}

	.poc-role {
		font-size: 11px;
		font-weight: 800;
		letter-spacing: 0.02em;
		text-transform: uppercase;
		color: #64748b;
		white-space: nowrap;
	}

	.poc-name {
		font-size: 13px;
		font-weight: 650;
		color: #0f172a;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}

	.poc-call {
		font-size: 12px;
		font-weight: 800;
		color: #047857;
		white-space: nowrap;
		padding: 4px 10px;
		border-radius: 999px;
		background: #ecfdf5;
		border: 1px solid #a7f3d0;
	}

	@media (max-width: 768px) {
		.poc-name {
			font-size: 14px;
		}

		.poc-role {
			font-size: 10px;
		}

		.poc-call {
			font-size: 12px;
			padding: 5px 11px;
		}
	}
</style>
