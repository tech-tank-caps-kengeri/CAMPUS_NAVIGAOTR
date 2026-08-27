import asyncio
from playwright import async_api
from playwright.async_api import expect

BASE_URL = "http://localhost:5173"
CAMPUS_GPS = {"latitude": 12.8619, "longitude": 77.4388}


async def dismiss_whats_new(page):
    lets_go = page.get_by_role("button", name="Let's Go!", exact=True)
    if await lets_go.is_visible(timeout=2000):
        await lets_go.click()


async def run_test():
    pw = None
    browser = None
    context = None

    try:
        pw = await async_api.async_playwright().start()
        browser = await pw.chromium.launch(headless=True, args=["--window-size=1280,720"])
        context = await browser.new_context(geolocation=CAMPUS_GPS, permissions=["geolocation"])
        context.set_default_timeout(15000)
        page = await context.new_page()

        await page.goto(BASE_URL)
        await dismiss_whats_new(page)

        await page.get_by_text("Loading your campus...").wait_for(state="hidden", timeout=15000)

        upcoming_section = page.locator(".ui-section").filter(has_text="Upcoming Events")
        badge = upcoming_section.locator(".count-badge")
        await expect(badge).not_to_have_text("0", timeout=10000)

        await upcoming_section.locator(".event-card").first.click()
        await expect(page.locator(".trip-sheet, .sidebar-container.navigating")).to_be_visible(timeout=15000)

    finally:
        if context:
            await context.close()
        if browser:
            await browser.close()
        if pw:
            await pw.stop()


asyncio.run(run_test())
