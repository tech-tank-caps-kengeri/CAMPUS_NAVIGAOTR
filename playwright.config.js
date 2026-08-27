/** @type {import('@playwright/test').PlaywrightTestConfig} */
export default {
	testDir: 'tests/e2e',
	timeout: 60000,
	use: {
		baseURL: process.env.CAMPUS_NAV_URL || 'http://localhost:5173',
		headless: true,
		viewport: { width: 1280, height: 720 },
		geolocation: { latitude: 12.8619, longitude: 77.4388 },
		permissions: ['geolocation']
	},
	webServer: {
		command: 'npm run dev -- --host 127.0.0.1 --port 5173',
		url: 'http://127.0.0.1:5173',
		reuseExistingServer: true,
		timeout: 120000
	}
};
