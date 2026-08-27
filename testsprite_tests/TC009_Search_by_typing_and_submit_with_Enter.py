import asyncio
from playwright import async_api
from playwright.async_api import expect

BASE_URL = "http://localhost:5173"
CAMPUS_GPS = {"latitude": 12.8619, "longitude": 77.4388}


async def dismiss_whats_new(page):
    lets_go = page.get_by_role("button", name="Let's Go!", exact=True)
    if await lets_go.is_visible(timeout=2000):
        await lets_go.click()
    close = page.get_by_role("button", name="×", exact=True).first
    if await close.is_visible(timeout=1000):
        await close.click()


async def run_test():
    pw = None
    browser = None
    context = None

    try:
        pw = await async_api.async_playwright().start()
        browser = await pw.chromium.launch(
            headless=True,
            args=["--window-size=1280,720", "--disable-dev-shm-usage"],
        )
        context = await browser.new_context(
            geolocation=CAMPUS_GPS,
            permissions=["geolocation"],
        )
        context.set_default_timeout(15000)
        page = await context.new_page()

        await page.goto(BASE_URL)
        await dismiss_whats_new(page)

        await page.get_by_role("button", name="Search", exact=True).click()
        search_input = page.get_by_placeholder("Search places, subvenues...", exact=True)
        await search_input.wait_for(state="visible")
        await search_input.fill("Block 1")
        await search_input.press("Enter")

        await expect(page.get_by_role("heading", name="Block 1")).to_be_visible(timeout=15000)
        await asyncio.sleep(1)

    finally:
        if context:
            await context.close()
        if browser:
            await browser.close()
        if pw:
            await pw.stop()


asyncio.run(run_test())
