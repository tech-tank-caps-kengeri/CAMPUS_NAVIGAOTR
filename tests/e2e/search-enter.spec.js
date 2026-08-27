import { test, expect } from '@playwright/test';
import { dismissWhatsNew, grantCampusGeolocation, openSearch } from './helpers/campus.js';

test.describe('Search Enter (TC009 fix)', () => {
	test.beforeEach(async ({ context, page }) => {
		await grantCampusGeolocation(context);
		await page.goto('/');
		await dismissWhatsNew(page);
	});

	test('Enter selects first type-ahead match and opens Block 1 popup', async ({ page }) => {
		await openSearch(page);
		const input = page.getByPlaceholder('Search places, subvenues...');
		await input.fill('Block 1');
		await input.press('Enter');
		await expect(page.getByRole('heading', { name: 'Block 1' })).toBeVisible({ timeout: 10000 });
	});
});
