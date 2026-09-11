<script>
	import { createEventDispatcher } from 'svelte';

	export let open = false;

	const dispatch = createEventDispatcher();

	let rating = 0;
	let comment = '';
	let submitting = false;
	let error = '';
	let done = false;

	$: if (!open) {
		rating = 0;
		comment = '';
		submitting = false;
		error = '';
		done = false;
	}

	function close() {
		dispatch('close');
	}

	async function submit() {
		if (rating < 1 || rating > 5 || submitting) return;
		submitting = true;
		error = '';
		try {
			const { submitAnalyticsFeedback } = await import('$lib/analytics-client.js');
			await submitAnalyticsFeedback({ rating, comment });
			done = true;
			setTimeout(close, 1200);
		} catch {
			error = 'Could not send feedback. Try again.';
		} finally {
			submitting = false;
		}
	}
</script>

{#if open}
	<div class="fb-backdrop" on:click={close} role="presentation">
		<div
			class="fb-modal"
			role="dialog"
			aria-modal="true"
			aria-labelledby="fb-title"
			on:click|stopPropagation
		>
			{#if done}
				<div class="fb-thanks">
					<p>Thanks for the feedback!</p>
				</div>
			{:else}
				<button type="button" class="fb-close" on:click={close} aria-label="Close">×</button>
				<h2 id="fb-title">How’s Campus Navigator?</h2>
				<p class="fb-sub">Quick rating helps us improve routing and events.</p>

				<div class="fb-stars" role="group" aria-label="Rating">
					{#each [1, 2, 3, 4, 5] as star}
						<button
							type="button"
							class="fb-star"
							class:active={rating >= star}
							on:click={() => (rating = star)}
							aria-label={`${star} star${star === 1 ? '' : 's'}`}
						>
							★
						</button>
					{/each}
				</div>

				<label class="fb-label" for="fb-comment">Anything to share? (optional)</label>
				<textarea
					id="fb-comment"
					bind:value={comment}
					maxlength="500"
					rows="3"
					placeholder="What worked? What didn’t?"
				></textarea>

				{#if error}
					<p class="fb-error">{error}</p>
				{/if}

				<div class="fb-actions">
					<button type="button" class="fb-skip" on:click={close}>Not now</button>
					<button
						type="button"
						class="fb-send"
						disabled={rating < 1 || submitting}
						on:click={submit}
					>
						{submitting ? 'Sending…' : 'Send'}
					</button>
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.fb-backdrop {
		position: fixed;
		inset: 0;
		z-index: 4000;
		background: rgba(15, 23, 42, 0.45);
		display: flex;
		align-items: flex-end;
		justify-content: center;
		padding: 16px;
		box-sizing: border-box;
	}

	.fb-modal {
		position: relative;
		width: min(420px, 100%);
		background: #fff;
		border-radius: 20px;
		padding: 20px 18px 16px;
		box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
		margin-bottom: env(safe-area-inset-bottom, 0px);
	}

	@media (min-width: 769px) {
		.fb-backdrop {
			align-items: center;
		}
	}

	.fb-close {
		position: absolute;
		top: 10px;
		right: 12px;
		width: 32px;
		height: 32px;
		border: none;
		border-radius: 50%;
		background: rgba(15, 23, 42, 0.06);
		font-size: 20px;
		line-height: 1;
		cursor: pointer;
		color: #64748b;
	}

	h2 {
		margin: 0 28px 6px 0;
		font-size: 18px;
		font-weight: 800;
		color: #0f172a;
	}

	.fb-sub {
		margin: 0 0 14px;
		font-size: 13px;
		color: #64748b;
		line-height: 1.4;
	}

	.fb-stars {
		display: flex;
		gap: 6px;
		margin-bottom: 14px;
	}

	.fb-star {
		border: none;
		background: transparent;
		font-size: 28px;
		color: #cbd5e1;
		cursor: pointer;
		padding: 0 2px;
		line-height: 1;
	}

	.fb-star.active {
		color: #f59e0b;
	}

	.fb-label {
		display: block;
		font-size: 12px;
		font-weight: 700;
		color: #475569;
		margin-bottom: 6px;
	}

	textarea {
		width: 100%;
		box-sizing: border-box;
		border: 1px solid rgba(15, 23, 42, 0.12);
		border-radius: 12px;
		padding: 10px 12px;
		font: inherit;
		font-size: 14px;
		resize: vertical;
		min-height: 72px;
		color: #0f172a;
	}

	.fb-error {
		margin: 8px 0 0;
		font-size: 12px;
		color: #dc2626;
	}

	.fb-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin-top: 14px;
	}

	.fb-skip,
	.fb-send {
		border: none;
		border-radius: 12px;
		padding: 10px 14px;
		font-weight: 700;
		font-size: 13px;
		cursor: pointer;
	}

	.fb-skip {
		background: transparent;
		color: #64748b;
	}

	.fb-send {
		background: #4f46e5;
		color: #fff;
	}

	.fb-send:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.fb-thanks {
		padding: 24px 8px;
		text-align: center;
		font-weight: 700;
		color: #047857;
	}
</style>
