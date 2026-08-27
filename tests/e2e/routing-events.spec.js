import { test, expect } from '@playwright/test';
import { dismissWhatsNew, grantCampusGeolocation, waitForCampusHub } from './helpers/campus.js';

test.describe('Events & routing (TC006 / block spotlight)', () => {
	test.beforeEach(async ({ context, page }) => {
		await grantCampusGeolocation(context);
		await page.goto('/');
		await dismissWhatsNew(page);
	});

	test('Campus Hub loads and shows upcoming events from fixtures', async ({ page }) => {
		await waitForCampusHub(page);
		const upcoming = page.locator('.ui-section').filter({ hasText: 'Upcoming Events' }).locator('.count-badge');
		await expect(upcoming).not.toHaveText('0');
	});

	test('past July events are not listed as upcoming', async ({ page }) => {
		await waitForCampusHub(page);
		await expect(page.getByText('Past July Demo')).not.toBeVisible();
	});

	test('navigating to Block 4 shows only near-future block events in popup', async ({ page }) => {
		await page.getByRole('button', { name: 'Search', exact: true }).click();
		await page.getByPlaceholder('Search places, subvenues...').fill('Block 4');
		await page.locator('.search-item-name', { hasText: 'Block 4' }).first().click();
		await expect(page.getByRole('heading', { name: 'Block 4' })).toBeVisible();
		await expect(page.getByText('MIME')).toBeVisible();
		await expect(page.getByText('Past July Demo')).not.toBeVisible();
	});
});
