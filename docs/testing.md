# Testing

Run with Node 24. Start Netlify Dev with `npm run dev` before running the scripts that target an existing server. Playwright can also start it automatically. Install Playwright Chromium with `npx playwright install chromium` if a suitable local Chrome or Chromium is unavailable.

| Command | Coverage |
| --- | --- |
| `npm test` | Deterministic game rules, hidden-state projection, valid and invalid moves, contested ownership, tie defense, deadlines, bots, scoring, seat recovery and capacity. Includes 1,000 seeded matches with round-completion, inventory and draw-distribution assertions. |
| `npm run test:e2e` | Chrome title and settings, live inspector, a full Quick Table, physical canvas shake, reveal and rematch, a two-browser private table, session reload, mobile touch and visual cues, expired invitation, missing WebGL fallback. |
| `npm run test:integration` | Four real public WebSocket clients, synchronized selected and stolen gifts, private cues, agreement on final scores, denied origin, malformed input, duplicate moves and oversized-frame handling. |
| `npm run load -- 24` | 24 simultaneous Quick Table rooms and four ping round trips per socket. |
| `npm run measure` | Menu transfer size, join-to-canvas duration, five-second animation frame sample and screenshots. |
| `npx netlify build --offline` | Production-context static build and Netlify configuration resolution. |

For the local restart rehearsal, set `WORKSHOP_RESTART=1` before `npm run test:integration`. The integration test updates the server entry's modification time to trigger the Netlify Dev process replacement. It waits for the checkpoint queue, observes the previous socket close, checks that the replacement has a new uptime and reclaims the same seat from Netlify Dev's Blobs sandbox. Run this test separately from other browser suites because it intentionally restarts their shared server.

## Recorded runs

- The Vitest suite passed **7 tests**, including 1,000 seeded matches.
- All **6 Playwright scenarios** passed on the final browser build across the main run and the private-table rerun. The private-table test waits for the guest's own session event before reloading.
- Four real WebSocket clients built a public game together and agreed on the final ownership and scores. The local restart rehearsal recovered the original seat from the Blobs sandbox.
- The bounded load sample admitted **24 clients** and returned **96 of 96 pings**. Join latency was **546 ms p50** and **555 ms p95**. Production capacity remains unmeasured.
- The production-context offline Netlify build, strict TypeScript and the dependency audit for production packages passed.

## Browser performance sample

| Chrome profile | Initial transfer | Quick Table click to 3D canvas | Mean animation callbacks | p95 frame interval |
| --- | ---: | ---: | ---: | ---: |
| Desktop, 1440 × 900 | 712 kB | 1.21 s | 116/s | 9 ms |
| Pixel 7 emulation | 712 kB | 1.04 s | 116/s | 9 ms |

The largest individual chunk is a 719 kB uncompressed Three.js bundle loaded when entering the tabletop. The load sample covers lobby admission and ping traffic. A separate health sample during active play reported 22 updates per second for one battle.

## Environment

Windows 11, Node 24.23.0, Netlify CLI 27.22.0, headless Chrome 158.0.8127.89, Intel Core i5-12450H, ANGLE on Intel UHD Graphics (Direct3D 11). Desktop and Pixel 7 emulation use the same laptop. Frame measurements capture browser animation callbacks over a five-second sample. Hosted deployment, sustained performance, physical phones and other browser engines remain unverified.

## Phase 1 coverage (phone shake and rattle)

`tests/shake.test.ts` covers: every gift has a valid `acoustics` description and materials are shared between gifts; signatures are deterministic and keep a parcel's noise fixed across shakes; noise stays bounded and only substitutes confusable materials; intensity normalization, the 10-per-second ceiling and gravity high-pass; the planner makes glass higher and longer than wood, metal bright and plush near-silent, and caps voices for hostile input; the server rate-limits shakes, rejects malformed intents, strips acoustics when `FEATURE_ACOUSTICS=0`, and never sends a cue to anyone but the shaker or acoustics inside `ROOM_STATE`. The Playwright test `a phone shake after an explicit tap...` emulates an iOS permission prompt and a stream of `devicemotion` events and asserts a private cue, the visual meter and a vibration call. Real device sensors are not covered. Verify on a physical phone after deploying.
## Phase 2 coverage (AI mates and themed packs)

`tests/ai.test.ts` uses a mocked model client, so no network or credits are needed. It covers markup and control-character stripping, the content filter (including ordinary themes such as "Dickens Christmas"), pack validation (wrong size, bad enums, duplicates, over-length, filtered text, invented values ignored), caching in memory and in a store, one regeneration after invalid JSON, fallback after timeout, upstream error, over-length output and injected output, injection themes never reaching the model, the kill switch, the per-table cap, the per-host theme rate limit, presence-only reporting of gateway variables, banter validation and canned fallback, identical outcomes with and without banter over 25 seeds, server-decided truthful and false claims, catalog-owned values under a themed pack, hidden unopened gifts, and the `SET_THEME` flow (host only, lobby only, wait then fallback, flag off, schema).

Not covered, and only possible after a production deploy: the real AI Gateway and whether the Netlify Server process receives its variables. After deploying, open `/api/health` and check `ai.mode` and `ai.gateway`.
## Phase 3 coverage (latency-fair tug-of-war)

`tests/fairness.test.ts` runs real engine code in virtual time (no sleeping). It covers clock estimation (outlier rejection, offset error within 8 ms median and 25 ms at the 95th percentile for a 250 ms link), the marker function (monotonic, exact inverse), seeded and public speed patterns, press verification, and the lifecycle (grace window, tape records, legacy fallback).

**Fairness harness.** A 20 ms link (10 ms one way) and a 250 ms link (125 ms one way, heavier queueing) share one reaction-time distribution (normal, 50 ms standard deviation around the marker) and each runs its own simulated ping-pong burst, so clock-sync error is included. Roles are randomized each duel. Recorded runs:

| 2,000 duels | 20 ms player win rate |
| --- | ---: |
| Fair mode (this release) | 50.05% |
| Receive-time judging with no compensation | 74.8% |

The asserted band is 50% ± 5%. Refused honest presses were 0.13% of all presses. Forged stamps (future, stale, replayed, rapid-fire, beyond what the connection explains, non-finite) are rejected without changing state. `tooling/integration.mjs` also sends timestamped presses and a forged future stamp against a real server.

The harness models network delay and human timing, not real device clocks, Wi-Fi bursts or browser input latency. Check the `?debug=1` overlay on real devices after deploying.
## Phase 4 coverage (redeploy resilience and join by phone)

- `tests/resilience.test.ts`: the real restart path with fake sockets. `SERVER_RESTARTING` and close 1012 reach every client, the seat resumes after an outage and the turn clock shows the same remaining time (within 250 ms of a 350 ms outage), a battle window moves forward by the outage and a press after the restart is judged correctly, nothing freezes with `FEATURE_RESILIENCE=0`, every absolute time shifts in `shiftMatch`, demo authorization (mode, secret length, exact header), and the QR (inline SVG, no external references, correct finder patterns).
- `node tooling/resilience.mjs` (`npm run test:resilience`): four real WebSockets reach a stealing battle on a running server, the demo endpoint restarts it mid-battle with a 2.5 s hold, all four sockets close with 1012, a wrong secret and GET get 404, every seat reconnects, the remaining battle time matches what it had (3633 ms before, 3441 ms after in the recorded run), and the attacker's on-time presses win. It needs the dev server started with `DEMO_MODE=1 DEMO_SECRET=<16+ chars>` and the same `DEMO_SECRET` exported.
- Playwright `a server restart shows the elves banner...`: Quick Table, a restart with a 3 s hold, the banner appears, the visible timer holds still for 1.6 s, the banner clears, the same seat reconnects (two `SESSION` frames), the remaining turn time is within 900 ms of its value at the freeze, and the game continues. It is skipped unless `DEMO_SECRET` is exported. The phase this test restarts in is whatever the Quick Table is in at that moment. The mid-battle case is covered by the unit test and the tooling script above.
- Playwright private-table test: the lobby shows the QR image.

Not covered: a real platform redeploy (the hosted `onShutdown` still needs a live verification) and scanning the QR with a physical phone camera.
## Phase 5 coverage (globe and replay)

`tests/globe.test.ts`: ring size and rate limit, coordinate coarsening, viewer cap and slow-viewer drop, malformed ring rejection, country centroids only for opted-in seats, no id, name, token or real place on the wall for seats that did not opt in, silence when the flag is off or a tug is defended, ring persistence across a restart, replay records without seed, token or place, the schema 2 archive, heist selection, replay id and heist visible only at results, and uniform 404s with rate limiting for replay access. `tooling/integration.mjs` joins a real globe viewer, plays a real match and asserts that the wall received the steal with none of the table's ids, tokens or names, then fetches the match's replay and checks for secrets. Playwright covers `/globe` (canvas, live state, practice heists), an unknown replay, the replay timeline of a finished Quick Table, and the heist box.

Visual check: the globe was inspected in headless Chrome screenshots against two halftone-globe reference pictures. `tests/globe-look.test.ts` covers the land mask (cities on land, oceans as water, coverage near a quarter of the map, no Antarctica, longitude wrap) and the dot grid (dots only on land, even spacing at the equator and at 60 degrees north, coarser grids on lower graphics settings). Hardware GPU performance and phones are unmeasured.
## Phase 6 coverage (crowd mode)

`tests/crowd.test.ts`: spectators receive only whitelisted message types and the public view (no cue, token, seed, acoustics or hidden gift); unwatchable tables, the spectator cap, the flag, and the table listing (no names); every gameplay message from a spectator leaves the match byte-identical; schema validation of `EMOTE`, `PREDICT` and `WATCH_ROOM`; the two-per-second limit and one coalesced broadcast per flush; backpressure drops; a 100-spectator flood during a live battle (80 polite fans and 20 abusive fans) keeps the battle tick at 10 or more updates in 700 ms, the event loop under 120 ms of lag, at most 5 `CROWD` broadcasts and disconnects only the abusive sockets; predictions (window, scoring, changing a pick, leaderboard, the gift is decided by the players); restart handling. Playwright runs two real browsers: a player at a public table and a spectator joining by link, who sees the lobby note and then the crowd panel, cheers, and appears on the player's screen as "1 watching".

Not covered: more than 100 real sockets on a deployed instance, and real-device performance of the particle burst.
### Exercising the AI path locally without a gateway

`tooling/mock-ai.mjs` is a stand-in for the optional AI Function. It answers pack requests with a "90s" pack and banter requests with tagged lines. Run it with `AI_PROXY_SECRET` (32 or more characters), and start the dev server with `AI_MODE=function AI_FUNCTION_URL=http://localhost:9911/` and the same secret. The server then runs the real code path (theme box, pending and ready states, themed names, bot lines, `/api/health` token counts) against a fake model. This was run once through a real browser: the theme showed "Ready.", revealed gifts carried themed names with catalog values, and bots spoke the mock lines. It proves the wiring. It does not prove the real gateway or a real model's output.