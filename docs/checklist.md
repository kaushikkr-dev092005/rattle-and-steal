# Development checklist

| Milestone | Status | Files and verification |
| --- | --- | --- |
| 1. Foundation | Verified locally | `netlify/server/index.ts`, `netlify.toml`, Vite and TypeScript. The first health and echo check passed in Netlify Dev. The final protocol has a health and ping smoke test. |
| 2. Engine | Verified | `server/game/`, `server/bots/`, `server/battles/`, `tests/match.test.ts`. 1,000 seeded matches completed with correct inventories and scores. |
| 3. Visual world | Verified in Chrome | `src/scenes/`, `src/styles/workshop.css`, `public/assets/`. Desktop and mobile-emulated screenshots inspected. |
| 4. Signature interactions | Verified locally | `src/game/interactions.ts`, `src/audio/engine.ts` and the authoritative battle engine. A browser shook a canvas parcel and received a private cue. Real sockets agreed on an attacker win. |
| 5. Multiplayer | Verified locally | `server/rooms/`, `server/persistence/`, `src/network/`. Four sockets finished one public table. Two browsers shared a private table. A Netlify Dev restart restored a seat. |
| 6. Polish | Verified in Chrome | `src/components/`, `src/scenes/` and `tests/e2e/`. Results, settings, inspector, keyboard choice, touch, visual clues and WebGL fallback checked. |
| 7. Release | Local checks complete. Hosted deployment pending. | `README.md`, `docs/`, `package-lock.json`, `tooling/`. Local builds, browser tests and bounded load executed. The Netlify CLI has no authenticated session or linked site. |

Browser and hosting coverage are listed in [Testing](testing.md). Architectural limits are listed in [Architecture](architecture.md).

## Feature rollout

| Phase | Feature | Status |
| --- | --- | --- |
| 0 | Deployment commands and local smoke test | Local verified. Hosted deploy pending login. |
| 1 | Phone shake, procedural rattle audio, haptics | Verified in tests and an emulated phone. Needs a physical phone. |
| 2 | AI table-mates and themed packs | Verified with a mocked model. Gateway unverified until deployed. |
| 3 | Latency-fair tug-of-war | Verified in a 2,000-duel harness and on a local server. |
| 4 | Restart banner, frozen timers, demo endpoint, QR | Verified locally including a mid-battle restart. |
| 5 | Heist Globe, replays, Heist of the Match card | Verified locally. |
| 6 | Crowd mode | Verified locally with two browsers and a flood test. |