# Campus Navigator — Main Route Preference PRD

## Product
CAPS Campus Navigator — SvelteKit campus walking map using outdoor walkway graph + Ola Maps fallback.

## Goal
Walking navigation must always prefer **main campus corridors and front entrances**. It must **never** send users on back-side / service / rear façades just because that path is geometrically shorter.

## Critical user flows to test
1. Search → select building → navigate (including **Enter** key)
2. Map click building → “Walk Here”
3. Sub-venue / block menu → venue navigate
4. Events sidebar → navigate to event venue
5. Deep link `?destination=<name>` and `?explore=<block>`
6. Block 4 **dual entrance** (Block-3-side vs main-road)
7. Devdan → Amphitheatre **left turn** on mid-campus path

## Acceptance criteria
- All menus resolve the **same main-entrance coordinates** for a given place (±15 m).
- Route polyline approaches the **front / main entrance**, not the back of the building.
- Outdoor graph: **1 connected component**, **0 endpoint gaps ≤ 18 m**.
- Block spotlight / block popup events: **today → +45 days only** (hide past July fest entries).
- Empty GeoJSON `destination` must not fall back to polygon first vertex for navigation.
- Priority places: Block 1, Block 3 / CAPS / Health, Block 4 (+ Gym / South Canteen), Block 5, Block 6, Architecture Block, North Canteen, MBA Canteen, Chapel, Open Auditorium, CCD, Amphitheatre 1/2, Devdan Block.
- Classic mode on/off should not change entrance choice.

## Test execution
| Layer | Command |
|-------|---------|
| Unit (routing + events) | `npm run test` |
| E2E (Playwright) | `npm run test:e2e` |
| TestSprite MCP | See `testsprite_tests/TESTSPRITE_RUN_FLOW.md` |

## Previously blocked TestSprite cases — status
| Case | Issue | Mitigation |
|------|-------|------------|
| TC009 | Enter search noop | Fixed: Enter selects first match |
| TC006/011 | No upcoming events / hub hang | Near-future `events.json` + hub load timeout |
| TC004 | No GPS | Playwright geolocation mock in helpers |
| TC007/010/014 | No admin creds | Conditional skip or env vars |
| TC008 | Intermittent 500 | Re-run; monitor server under load |

## Out of scope
- Admin auth flows (unless credentials provided)
- Indoor room-to-room Dijkstra except as outdoor approach to Block 1

## App URL
http://localhost:5173
