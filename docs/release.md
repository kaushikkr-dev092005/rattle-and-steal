# Netlify Unwrapped release

**Track** — Week 1 Games  
**Featured primitive** — Netlify Server

## Submission copy

**One line** — Shake mysterious gifts, guess what’s inside and steal the best haul in a real-time 3D holiday party game.

**What Netlify Server does** — A long-lived Netlify Server instance owns every turn, hidden gift, bot decision and three-second tug-of-war. Native WebSockets deliver private sound clues and shared battle updates. Lifecycle hooks and Blobs let players reclaim a seat after a restart.

**Deadline** — Monday, December 7, 2026 at 11:59 p.m. Pacific, or Tuesday, December 8 at 1:29 p.m. IST. Aim for December 7 in the evening IST. Pause production deploys after the deadline until the December 18 winner announcement. [Official competition rules](https://www.netlify.com/unwrapped/rules/)

## Deployment

Use a Netlify project with Server Early Access available and a Site/Team where you have deploy permissions. The locked CLI version exceeds the documented minimum of 27.17.0. Node.js 24 and the single small Server instance are configured in `netlify.toml`. The player build uses no runtime player credentials.

1. Authenticate the CLI and link the intended project with `npx netlify link`.
2. Build a draft deploy using `npx netlify deploy --build`. Open its HTTPS URL. Run `node tooling/probe.mjs` with `WORKSHOP_URL` set to that URL to check health and a WebSocket round trip.
3. Play Quick Table. Create a private room and join on another device. Check **Behind the Workshop** for the expected connection state, battle updates and persistent writes. Verify a reconnect against a staged restart.
4. Publish using `npx netlify deploy --build --prod` before the deadline. Repeat the live smoke tests and submit the verified HTTPS URL.

[Netlify Server deploy instructions](https://docs.netlify.com/build/server/get-started/#deploy)

### Deployment status

**Production URL:** not deployed yet. The Netlify CLI on the build machine has no login and no linked site, so nothing here is faked. Run these three steps from the repo root with Node 24 (replace `npx netlify` with `node node_modules/netlify-cli/bin/run.js` if the project path contains `&`, which breaks the `.cmd` shims on Windows):

```sh
npx netlify login
npx netlify link          # or: npx netlify init   (creates a new site)
npx netlify deploy --build --prod
```

Then record the printed URL here and run the post-deploy smoke test:

```sh
WORKSHOP_URL=https://<your-site>.netlify.app node tooling/probe.mjs
WORKSHOP_URL=https://<your-site>.netlify.app node tooling/integration.mjs
```

Manual post-deploy check: two desktop browsers and one phone join one Private Table, play a full match, then reload one client and confirm it reclaims its seat. The AI Gateway only activates after a production deploy exists, so run the Phase 2 gateway check (`/api/health` field `ai`) after the first prod deploy.

### Local smoke test (verified)

On Windows, `netlify dev` blocks on an interactive prompt unless `CI=1` is set. With `CI=1 netlify dev --offline` the server answers on `http://localhost:8888` in about 25 seconds. `node tooling/probe.mjs` and `node tooling/integration.mjs` both pass against it.

## 60-second demo

| Time | Show |
| --- | --- |
| 0–7 s | Open the workshop with audio available and click **Quick Table**. “One real seat and three workshop regulars.” |
| 7–22 s | Hold and drag a parcel. Shake gently, then sharply. Let the audience hear the different impacts and enable the visual clue if helpful. |
| 22–37 s | Unwrap a parcel or choose an opponent’s revealed gift. Let the reveal show the physical object and score. |
| 37–52 s | Show a tug from a real match. Time a pull as the marker reaches gold. Show the gift transfer or the defender keeping it. |
| 52–60 s | Open **Behind the Workshop**. Point out live WebSockets, the current room and the saved checkpoint. “The server decides who gets the gift.” |

Turn order and steals vary. If recording the demo, use a live battle from the same session or a clearly labeled cut from another real match.

### AI Gateway check (after the first production deploy)

1. Open `https://<site>/api/health`. `ai.mode` should be `direct` and `ai.gateway.anthropicKey` should be `true`.
2. If it says `off` with every gateway value `false`, the Server process did not receive the variables. Enable the Function fallback: add `[functions]` with `directory = "netlify/ai-function"` to `netlify.toml`, set `AI_MODE=function`, `AI_PROXY_SECRET` (32 or more random characters) and `AI_FUNCTION_URL=https://<site>/.netlify/functions/ai-complete`, then redeploy. This path has not been exercised against a real deploy.
3. Kill switch: set `AI_ENABLED=0`. Individual features: `FEATURE_AI_MATES=0`, `FEATURE_THEME_PACKS=0`. The Free plan limit is 90 credits per minute per team, which is why all text is generated once per table and cached.
### Demo environment variables

| Variable | Purpose |
| --- | --- |
| `DEMO_MODE=1` | Enables `POST /api/__demo/graceful-restart`. Leave unset in normal operation. |
| `DEMO_SECRET` | 16 or more random characters. Sent in the `x-demo-secret` header. Never commit it. |
| `FEATURE_RESILIENCE`, `FEATURE_QR`, `FEATURE_FAIR_TUG`, `FEATURE_PHONE_SHAKE`, `FEATURE_ACOUSTICS`, `FEATURE_AI_MATES`, `FEATURE_THEME_PACKS` | Set to `0` to switch a feature off without a code change. |
| `TUG_MAX_COMP_MS` | Latency compensation cap for the tug-of-war (default 150, maximum 300). |

The full 60 to 90 second walkthrough, including the restart beat, is in [demo-script.md](demo-script.md).