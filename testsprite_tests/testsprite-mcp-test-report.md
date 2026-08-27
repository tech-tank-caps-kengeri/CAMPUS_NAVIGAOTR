# TestSprite AI Testing Report(MCP)

---

## 1️⃣ Document Metadata
- **Project Name:** Campus-Navigator
- **Date:** 2026-08-27
- **Prepared by:** TestSprite AI Team
- **Local endpoint:** http://localhost:5173/
- **Server mode:** development (15 high-priority frontend tests)
- **Focus instruction:** Prefer/assert MAIN campus routes and FRONT entrances; fail on back-side approaches. Priority places: Block 1, Block 3/CAPS, Block 4, Block 5, Block 6, Architecture, North Canteen, MBA Canteen, Chapel. Exercise search, map Walk Here, and sub-venue menus.

---

## 2️⃣ Requirement Validation Summary

### Requirement: Search → select place → start walking navigation
- **Description:** Visitor can find a campus destination via search (or related discovery) and begin walking navigation toward a main/front entrance.

#### Test TC001 Search for a campus place and start walking navigation
- **Test Code:** [TC001_Search_for_a_campus_place_and_start_walking_navigation.py](./TC001_Search_for_a_campus_place_and_start_walking_navigation.py)
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/1b12f6cc-7f30-4025-b5a0-58a240e56b1d
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** Search → select → start walk flow succeeded. Supports the core “find place and navigate” path used for priority buildings.
---

#### Test TC002 Start walking navigation to a searched campus place
- **Test Code:** [TC002_Start_walking_navigation_to_a_searched_campus_place.py](./TC002_Start_walking_navigation_to_a_searched_campus_place.py)
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/691de853-4773-469b-9e47-83aa112a7dfe
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** Live trip guidance (distance/ETA/turn state) appeared after starting walk from search. Does not by itself prove front-entrance geometry vs rear approach.
---

#### Test TC009 Search by typing and submit with Enter
- **Test Code:** [TC009_Search_by_typing_and_submit_with_Enter.py](./TC009_Search_by_typing_and_submit_with_Enter.py)
- **Test Error:** Type-ahead suggestions did not appear; Enter did not select a destination. Input showed “Block”; map labels for Block 1/3/4 were visible, but no suggestion list or destination panel opened.
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/daf2b5d8-f3c7-43a1-9685-9f23300014a8
- **Status:** ❌ Failed
- **Severity:** MEDIUM
- **Analysis / Findings:** Enter/type-ahead search path is broken or not implemented as the test expects. Sidebar block buttons still work as an alternate discovery path, but keyboard search is a gap for priority-place access.
---

### Requirement: Live walking guidance, arrival, and trip controls
- **Description:** Active navigation shows guidance; user can recenter, stop, and eventually see arrival celebration.

#### Test TC003 Follow live navigation guidance until arrival
- **Test Code:** [TC003_Follow_live_navigation_guidance_until_arrival.py](./TC003_Follow_live_navigation_guidance_until_arrival.py)
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/37f730c6-1871-48ff-9106-08659c4e80f2
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** Live guidance flow completed successfully in the automated run.
---

#### Test TC004 Recenter the map during active navigation
- **Test Code:** [TC004_Recenter_the_map_during_active_navigation.py](./TC004_Recenter_the_map_during_active_navigation.py)
- **Test Error:** BLOCKED — app could not obtain GPS (“Unable to get your GPS location…” / “Waiting for GPS location…”). Recenter/End walk UI visible while navigating to Block 1, but recenter-on-current-location could not be verified.
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/e4f99d0b-5280-4cbf-b611-22fd6b13e483
- **Status:** ⚠️ Blocked
- **Severity:** MEDIUM
- **Analysis / Findings:** Headless/automated environment lacks reliable geolocation. Recenter cannot be validated without mocked GPS. Not an application routing-quality failure by itself.
---

#### Test TC005 Stop an active walking route
- **Test Code:** [TC005_Stop_an_active_walking_route.py](./TC005_Stop_an_active_walking_route.py)
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/f8b97068-d00a-4601-ab7e-72356a023786
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** Stopping an active walk returns the map to a non-navigation state as expected.
---

#### Test TC008 Arrive at the destination and see celebration state
- **Test Code:** [TC008_Arrive_at_the_destination_and_see_celebration_state.py](./TC008_Arrive_at_the_destination_and_see_celebration_state.py)
- **Test Error:** BLOCKED — page showed HTTP 500 Internal Error; no search/navigation UI available.
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/69b6ecaa-e4b2-4d20-8037-c0cc34dd89a8
- **Status:** ⚠️ Blocked
- **Severity:** HIGH
- **Analysis / Findings:** Transient or environment 500 during this run blocked arrival-celebration coverage. Worth reproducing locally; may be flaky under concurrent tunnel load.
---

#### Test TC013 Stop navigation from the trip sheet
- **Test Code:** [TC013_Stop_navigation_from_the_trip_sheet.py](./TC013_Stop_navigation_from_the_trip_sheet.py)
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/f407b321-3455-4cb9-8220-49c41fb42560
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** Trip-sheet stop control works and clears active guidance.
---

### Requirement: Events → navigate to venue
- **Description:** Browse live/upcoming events and navigate to the event venue (preferring main/front approach).

#### Test TC006 Browse events and navigate to an event venue
- **Test Code:** [TC006_Browse_events_and_navigate_to_an_event_venue.py](./TC006_Browse_events_and_navigate_to_an_event_venue.py)
- **Test Error:** BLOCKED — Campus Hub shows “No events found today.” / “No upcoming events found.”; no UI to seed events.
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/74b6cb84-5caf-46a1-ae43-519a3e1fb8be
- **Status:** ⚠️ Blocked
- **Severity:** MEDIUM
- **Analysis / Findings:** Empty event data in the environment; cannot validate event-venue entrance routing without seeded fixtures.
---

#### Test TC011 Browse live events and start navigation to an event venue
- **Test Code:** [TC011_Browse_live_events_and_start_navigation_to_an_event_venue.py](./TC011_Browse_live_events_and_start_navigation_to_an_event_venue.py)
- **Test Error:** BLOCKED — sidebar stuck on “Loading your campus…”; event lists never appeared.
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/6881caf4-1280-4711-bd89-c5e1104b32b8
- **Status:** ⚠️ Blocked
- **Severity:** HIGH
- **Analysis / Findings:** Campus Hub load hang is a reliability issue for event-driven navigation. Distinct from empty-events case in TC006.
---

### Requirement: Admin authentication and staff/event management
- **Description:** Admin sign-in, staff user creation, event creation, and dashboard session persistence. (Out of scope for main-route PRD, but present in generated plan.)

#### Test TC007 Create a new campus event and see it in the public events list
- **Test Code:** [TC007_Create_a_new_campus_event_and_see_it_in_the_public_events_list.py](./TC007_Create_a_new_campus_event_and_see_it_in_the_public_events_list.py)
- **Test Error:** BLOCKED — “Invalid credentials or admin access disabled”; stayed on Admin Login.
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/099c71fd-587d-49ae-94cf-6e8168031ee4
- **Status:** ⚠️ Blocked
- **Severity:** MEDIUM
- **Analysis / Findings:** Missing/invalid admin credentials in TestSprite session; cannot create events via UI.
---

#### Test TC010 Create a staff user with a role
- **Test Code:** [TC010_Create_a_staff_user_with_a_role.py](./TC010_Create_a_staff_user_with_a_role.py)
- **Test Error:** BLOCKED — same admin login failure (“Invalid credentials or admin access disabled”).
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/f9523077-7587-437c-87be-9bf669a6d659
- **Status:** ⚠️ Blocked
- **Severity:** MEDIUM
- **Analysis / Findings:** Admin auth prerequisite failed; staff-user flow not exercised.
---

#### Test TC012 Block access to the admin dashboard without signing in
- **Test Code:** [TC012_Block_access_to_the_admin_dashboard_without_signing_in.py](./TC012_Block_access_to_the_admin_dashboard_without_signing_in.py)
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/585dd027-90d0-48ec-a02c-72251a6c1cf1
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** Unauthenticated access to admin is correctly blocked.
---

#### Test TC014 Keep the dashboard available after sign in
- **Test Code:** [TC014_Keep_the_dashboard_available_after_sign_in.py](./TC014_Keep_the_dashboard_available_after_sign_in.py)
- **Test Error:** BLOCKED — login with example@gmail.com / password123 failed; admin access disabled or credentials invalid.
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/9f02b682-0d9d-4166-b5bb-701bc658b4e2
- **Status:** ⚠️ Blocked
- **Severity:** MEDIUM
- **Analysis / Findings:** Session persistence after login could not be validated without working admin credentials.
---

### Requirement: Destination deep links
- **Description:** Opening `?destination=` / related deep links lands on the correct map destination state.

#### Test TC015 Open a destination deep link on the correct map state
- **Test Code:** [TC015_Open_a_destination_deep_link_on_the_correct_map_state.py](./TC015_Open_a_destination_deep_link_on_the_correct_map_state.py)
- **Test Visualization and Result:** https://www.testsprite.com/dashboard/mcp/tests/623b9c92-eb1e-58ad-82d9-96c5e643fe7c/test/2439d7af-b005-4930-9da7-d9a557b5836e
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** Deep-link destination map state opened correctly — useful entry point for priority places when search type-ahead fails.
---

## 3️⃣ Coverage & Matching Metrics

- **46.67%** of tests passed (7 / 15)
- **1 failed**, **7 blocked**, **0 partial**
- Development-mode run capped at 15 high-priority frontend tests

| Requirement | Total Tests | ✅ Passed | ❌ Failed | ⚠️ Blocked |
|-------------|-------------|-----------|-----------|------------|
| Search → walk navigation | 3 | 2 | 1 | 0 |
| Live guidance / trip controls / arrival | 5 | 3 | 0 | 2 |
| Events → navigate to venue | 2 | 0 | 0 | 2 |
| Admin auth & management | 4 | 1 | 0 | 3 |
| Destination deep links | 1 | 1 | 0 | 0 |
| **Overall** | **15** | **7** | **1** | **7** |

**Main-route / front-entrance coverage note:** Passing search→walk cases (TC001–TC003) exercised navigation start/guidance, including toward Block 1 in at least one blocked recenter scenario, but the suite did **not** produce explicit pass/fail assertions that route polylines approach front/main entrances vs rear façades for all priority places (Architecture, North/MBA Canteen, Chapel, Blocks 3–6). Walk Here and sub-venue menu paths were under-covered relative to the routing PRD.

---

## 4️⃣ Key Gaps / Risks

1. **Enter/type-ahead search failed (TC009)** — keyboard search does not surface suggestions or select destinations; weakens discovery for priority places.
2. **Front-entrance routing not explicitly proven** — no automated geometric assertion that routes avoid building backs for the full priority list; risk remains for MAIN corridor preference regressions.
3. **GPS unavailable in automation (TC004)** — recenter and live “current location” behaviors need mocked geolocation for CI/TestSprite.
4. **Events path blocked** — empty events (TC006) and Hub stuck on “Loading your campus…” (TC011) block event-venue navigation tests.
5. **Admin credentials missing/disabled** — TC007/TC010/TC014 blocked; also prevents seeding events via UI.
6. **Intermittent 500 (TC008)** — arrival celebration untested; investigate server/error stability under concurrent test load.
7. **Incomplete PRD path coverage** — map “Walk Here” and sub-venue menus were not clearly isolated as dedicated passed cases in this 15-test batch.

---
