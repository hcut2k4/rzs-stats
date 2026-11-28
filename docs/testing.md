# Testing

Backend tests in `backend/src/test/java/com/rzs/stats/`, run with `./mvnw test`:

| Area | Tests |
|------|-------|
| Stats | `StatsServiceTest`, `StatsControllerTest`, `StatsCacheTest` |
| Elo | `EloServiceTest`, `EloHistoryServiceTest`, `EloControllerTest`, `EloPersistenceTest` |
| QB | `QbStatsCalculatorTest`, `QbStatsServiceTest`, `QbStatsSyncServiceTest`, `QbControllerTest`, `QbStatsPersistenceTest` |
| Sync & admin | `SyncServiceTest`, `SyncSchedulerTest`, `AdminControllerTest`, `CacheWarmingServiceTest`, `SyncPipelineFlowTest`, `SyncSettingsPersistenceTest` |
| Auth | `AdminTokenTest`, `AdminTokenUnsetTest` — both the gated and the open case |
| Repository | `GameRepositoryTest` |

Service tests use Mockito for repositories. Key `StatsServiceTest` helpers:
- `team(id, name)` creates `TeamEntity`
- `game(id, home, away, homeScore, awayScore)` creates a completed game
- `futureGame(id, home, away)` creates an unplayed game

Persistence tests (`*PersistenceTest`) use a real DB rather than mocks — that's where unique constraints and upsert behavior get verified.

Every bug fix should have a regression test that verifies the exact invariant that was broken (e.g., `sosTotalBetweenPlayedAndLeft` for the SoS Total < min(Played, Left) bug).

Frontend tests in `frontend/src/test/` — Vitest + Testing Library. Run with `npm test -- --run`. Tests that render a page must wrap it in a `MemoryRouter`; page tests mock `api/client` with `vi.mock('../api/client')` and resolve every endpoint used by the rendered routes.

Export specs are tested by mocking `../components/ExportMenu` with a stub that records its `spec` prop (see `exportStandings.test.js`), then asserting through `toRows`, `csvText`, `buildWorkbook` and `aiText`. That keeps the test on the data a user would export rather than on button clicks, and lets it check that `api.params` still matches the rows after out-of-order responses.

Playoff JSON fixtures use real backend responses and production Jackson configuration; plain `cd backend && ./mvnw test` compares them.
Regenerate with `cd backend && ./mvnw -Dtest=PlayoffFixturesTest -Dfixtures.update=true test`; review `frontend/src/test/fixtures/playoffs/*.json`.
Fixtures use fixed seeds, stable ordering, and normalized timestamps; `PlayoffComputeBenchmarkTest` (tag `benchmark`, enable with `-Dplayoffs.benchmark=true`) reports seeding counts.

Playoff computation regressions compare the shared baseline against the preserved separate simulation paths at 2,000 simulations for completed and in-season schedules, including championship advancement and final-win buckets. Service tests cover odds, championship and Path wins-needed parity, canonical leverage defaults, undersampled risk fallback, and provenance retained after input changes. Sync flow tests use H2 and a real local HTTP upstream: failures after team updates roll back writes, evict playoff caches and preserve successful status; unchanged syncs retain caches and perform no simulation.

Sync pipeline regressions use real Spring transaction/cache proxies, H2 and a local HTTP server. They cover idle polls, score/team edits, QB retry and warm ordering, startup FULL, stage/week escalation, playoff week gaps, settings validation and overlapping admin requests. Settings and unchanged QB-row persistence also have database-only coverage. Local HTTP tests require permission to bind loopback sockets.

## Browser verification

Browser verification requires **Node >= 20** (Playwright 1.65), a reachable local backend with synced league data, and a **QB sync run**; QB pages stay empty without that separate sync. From `frontend/`, run `npx playwright install chromium`, then `npm run test:e2e`. Start the backend first (`./dev.sh`, or the embedded-db command in Operations), and sync league and QB data from Admin. For a non-default backend port use, for example, `BACKEND_URL=http://localhost:8081 npm run test:e2e`. The preflight exits with a clear message if the backend is unreachable or has no seasons. Both Vite dev and production preview proxy `/api` to `BACKEND_URL`, defaulting to `http://localhost:8080`. The suite builds production assets and starts its own preview server.

Desktop Chromium at 1280px and iPhone-sized touch Chromium run by default. WebKit is opt-in: install it with `npx playwright install webkit`, install its host libraries with `npx playwright install-deps webkit`, then run `E2E_WEBKIT=1 npm run test:e2e` (also set `BACKEND_URL` when needed). WebKit was not runnable in the coordinator's environment because the required host libraries were unavailable. Playwright WebKit is not identical to Safari on an actual iPhone; these checks do not constitute real-device QA. Chromium checks native touch swipes; WebKit uses wheel scrolling because Playwright exposes no WebKit swipe API. Screenshots go to the task scratchpad (override `SHOTS_DIR`); traces and failure artifacts stay uncommitted in `frontend/test-results/`.

`npm run test:perf` compares production master and branch Probability-tab renders, discards one warmup, and reports the median of at least ten runs, absolute milliseconds and percentage difference. It builds a fresh `git archive master` in `/tmp`, captures master comparison screenshots at both sizes, and never switches the active branch. Override `PERF_RUNS` if needed. If both 20% and 10ms regression thresholds are exceeded, lazy-mount floating hooks and rerun.

The perf script measures request/interaction latency as a conservative benchmark of the Probability tab.
