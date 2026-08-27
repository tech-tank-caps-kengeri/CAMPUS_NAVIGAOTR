/** Shared Playwright helpers for Campus Navigator E2E / TestSprite scripts. */

export const BASE_URL = process.env.CAMPUS_NAV_URL || 'http://localhost:5173';

/** Campus center — inside bounds for navigation. */
export const CAMPUS_GPS = {
	latitude: 12.8619,
	longitude: 77.4388,
	accuracy: 8
};

export async function dismissWhatsNew(page) {
	const letsGo = page.getByRole('button', { name: "Let's Go!", exact: true });
	if (await letsGo.isVisible({ timeout: 2000 }).catch(() => false)) {
		await letsGo.click();
	}
	const close = page.getByRole('button', { name: '×', exact: true }).first();
	if (await close.isVisible({ timeout: 1000 }).catch(() => false)) {
		await close.click();
	}
}

export async function grantCampusGeolocation(context) {
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation(CAMPUS_GPS);
}

export async function openSearch(page) {
	await page.getByRole('button', { name: 'Search', exact: true }).click();
	await page.getByPlaceholder('Search places, subvenues...').waitFor({ state: 'visible' });
}

export async function searchAndSelect(page, query) {
	await openSearch(page);
	const input = page.getByPlaceholder('Search places, subvenues...');
	await input.fill(query);
	await page.locator('.search-item-name', { hasText: query }).first().click();
}

export async function waitForCampusHub(page) {
	await page.getByText('Loading your campus...').waitFor({ state: 'hidden', timeout: 15000 });
}

export async function expectUpcomingEvents(page, min = 1) {
	await waitForCampusHub(page);
	const badge = page.locator('.ui-section').filter({ hasText: 'Upcoming Events' }).locator('.count-badge');
	await badge.waitFor({ state: 'visible' });
	const text = await badge.innerText();
	assertMin(parseInt(text, 10), min, 'Upcoming Events count');
}

function assertMin(actual, min, label) {
	if (Number.isNaN(actual) || actual < min) {
		throw new Error(`${label}: expected >= ${min}, got ${actual}`);
	}
}
