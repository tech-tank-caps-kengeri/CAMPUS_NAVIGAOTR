import asyncio
import re
from playwright import async_api
from playwright.async_api import expect

async def run_test():
    pw = None
    browser = None
    context = None

    try:
        # Start a Playwright session in asynchronous mode
        pw = await async_api.async_playwright().start()

        # Launch a Chromium browser in headless mode with custom arguments
        browser = await pw.chromium.launch(
            headless=True,
            args=[
                "--window-size=1280,720",
                "--disable-dev-shm-usage",
                "--ipc=host",
                "--single-process"
            ],
        )

        # Create a new browser context (like an incognito window)
        context = await browser.new_context()
        # Wider default timeout to match the agent's DOM-stability budget;
        # auto-waiting Playwright APIs (expect, locator.wait_for) inherit this.
        context.set_default_timeout(15000)

        # Open a new page in the browser context
        page = await context.new_page()

        # Interact with the page elements to simulate user flow
        # -> navigate
        await page.goto("http://localhost:5173/")
        try:
            await page.wait_for_load_state("domcontentloaded", timeout=5000)
        except Exception:
            pass
        
        # -> Open the search panel by clicking the 'Search' button so a destination (e.g., 'Block 1') can be looked up.
        # Search button
        elem = page.get_by_role('button', name='Search', exact=True)
        await elem.click(timeout=10000)
        
        # -> Type 'Block 1' into the search field labeled 'Search places, subvenues...' and wait for suggestions to appear.
        # Search places, subvenues... text field
        elem = page.get_by_placeholder('Search places, subvenues...', exact=True)
        await elem.wait_for(state="visible", timeout=10000)
        await elem.fill("Block 1")
        
        # -> Close the 'What's New in v1.2' modal by clicking the "Let's Go!" button, then select 'Block 1' from the Campus Blocks list to focus the map on that destination.
        # Let's Go! button
        elem = page.get_by_role('button', name="Let's Go!", exact=True)
        await elem.click(timeout=10000)
        
        # -> Close the 'What's New in v1.2' modal by clicking the "Let's Go!" button, then select 'Block 1' from the Campus Blocks list to focus the map on that destination.
        # 🏢 Block 1 button
        elem = page.get_by_role('button', name='🏢 Block 1', exact=True)
        await elem.click(timeout=10000)
        
        # --> Assertions to verify final state
        
        # --> The app was opened with the deep link for Block 1 in the URL.
        # Assert-outcome: passed
        # Assert: URL contains the destination deep-link parameter for Block 1.
        await expect(page).to_have_url(re.compile("destination=Block\\+1"), timeout=15000), "URL contains the destination deep-link parameter for Block 1."
        
        # --> Destination details for 'Block 1' are displayed, including the 'Getting your bearings… to Block 1' text and action buttons.
        await page.locator("xpath=/html/body/div[1]/div[1]/div[4]/div/div[2]/button[1]").nth(0).scroll_into_view_if_needed()
        # Assert-outcome: passed
        # Assert: The Recenter action button is visible in the details panel.
        await expect(page.locator("xpath=/html/body/div[1]/div[1]/div[4]/div/div[2]/button[1]").nth(0)).to_be_visible(timeout=15000), "The Recenter action button is visible in the details panel."
        await page.locator("xpath=/html/body/div[1]/div[1]/div[4]/div/div[2]/button[2]").nth(0).scroll_into_view_if_needed()
        # Assert-outcome: passed
        # Assert: The End walk action button is visible in the details panel.
        await expect(page.locator("xpath=/html/body/div[1]/div[1]/div[4]/div/div[2]/button[2]").nth(0)).to_be_visible(timeout=15000), "The End walk action button is visible in the details panel."
        await asyncio.sleep(5)

    finally:
        if context:
            await context.close()
        if browser:
            await browser.close()
        if pw:
            await pw.stop()

asyncio.run(run_test())
    