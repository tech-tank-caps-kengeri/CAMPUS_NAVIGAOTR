# TestSprite — Campus Navigator Full Test Flow

Run this after `npm run dev` (app at **http://localhost:5173**).

## 1. Prerequisites

```powershell
cd D:\gitlab-test\Campus-Navigator
npm install
npm run dev
```

In a **new Agent chat** with TestSprite MCP enabled:

```text
Help me test Campus-Navigator with TestSprite.

App URL: http://localhost:5173
Project path: D:\gitlab-test\Campus-Navigator
Type: frontend, scope: codebase

Use testsprite_tests/testsprite_routing_test_plan.json as the primary plan.
Also re-run previously BLOCKED cases TC004, TC006, TC008, TC009, TC011, TC007, TC010, TC014.

Before UI tests:
- Dismiss "What's New" modal if shown
- Grant geolocation: lat 12.8619, lng 77.4388 (inside campus)
- Wait until Campus Hub is NOT showing "Loading your campus..." (max 15s)

Routing acceptance:
- Outdoor routes must use main walkways, never cut through building interiors
- Block 4: two entrances — Block-3-side vs main-road by shortest outdoor path
- Devdan → Amphitheatre: turn LEFT on mid-campus path, not straight north U-loop
- Block events / trip spotlight: only today → +45 days (hide July past events like MIME/STREET PLAY/PHOTOGRAPHY if past)

Admin-blocked tests (TC007, TC010, TC014): skip unless ADMIN_EMAIL and ADMIN_PASSWORD env vars are set.
```

## 2. Local unit tests (no TestSprite)

```powershell
npm run test          # routing + events logic (node --test)
npm run test:e2e      # Playwright (needs npm install @playwright/test first)
npm run test:all
```

## 3. Test matrix

| ID | Area | Previously | Fix / coverage |
|----|------|------------|----------------|
| TC001–TC005 | Search & nav | Partial pass | Geolocation mock in helpers |
| TC006 | Events → nav | **Blocked** (no upcoming events) | `events.json` near-future fixtures |
| TC009 | Enter search | **Failed** | Enter selects first match |
| TC011 | Live events hub | **Blocked** (loading hang) | Hub load timeout + fixtures |
| TC004 | Recenter GPS | **Blocked** | `grantCampusGeolocation` helper |
| TC007/010/014 | Admin | **Blocked** | Needs admin credentials |
| TC008 | Arrival | **500** | Re-run; check server logs |
| TC016 | Outdoor graph | New | Single component, 0 gaps ≤18m |
| TC017 | Block 4 doors | New | Path picks correct entrance |
| TC018 | Devdan → Amphi | New | Left turn, no north loop |
| TC019 | Block spotlight | New | Past events hidden |
| TC020 | Walkway connectors | New | Priority pins on graph |
| TC021 | NH → Block 1/4 | New | Direct west approach |
| TC022 | Sub-venue entrances | New | Same pins as search |

## 4. Generate & execute via TestSprite MCP

```text
testsprite_generate_code_and_execute
  projectName: Campus-Navigator
  projectPath: D:/gitlab-test/Campus-Navigator
  testIds: []   # all cases
  additionalInstruction: Use testsprite_routing_test_plan.json; mock GPS; dismiss What's New modal
```

Or run specific routing cases only:

```text
testIds: ["TC016","TC017","TC018","TC019","TC009","TC006","TC011"]
```

## 5. Blocked-case playbook

### TC009 — Search Enter
- Type `Block 1` → press **Enter**
- Expect Block 1 sub-venue popup heading visible

### TC006 / TC011 — Events
- Campus Hub must show **Upcoming Events count ≥ 1**
- Click MIME / STREET PLAY (if date ≥ today)
- Expect navigation trip sheet active

### TC004 — Recenter
- Start nav to Block 3 with mocked GPS
- Click **Recenter** — map recenters, nav stays active

### TC007 / TC010 / TC014 — Admin
Set env before run:
```powershell
$env:ADMIN_EMAIL="your-admin@caps.edu"
$env:ADMIN_PASSWORD="..."
```
Or mark as **skipped** in report with reason.

### TC008 — Arrival celebration
- Mock GPS near destination (< 25m)
- Expect arrival overlay / celebration UI

## 6. Files

| File | Purpose |
|------|---------|
| `tests/routing/*.test.js` | Node unit tests |
| `tests/e2e/*.spec.js` | Playwright E2E |
| `tests/e2e/helpers/campus.js` | Shared GPS/modal helpers |
| `testsprite_tests/testsprite_routing_test_plan.json` | TestSprite routing plan |
| `testsprite-routing-prd.md` | Product acceptance criteria |
| `src/lib/outdoor-routing.js` | Walkway graph (testable) |
| `src/lib/event-utils.js` | Near-future event filters |

## 7. Expected unit test output

```
✔ outdoor walkway graph (5 tests)
✔ event date filters (5 tests)
✔ main entrance resolver (4 tests)
```
