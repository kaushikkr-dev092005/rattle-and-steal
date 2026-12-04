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

## 60-second demo

| Time | Show |
| --- | --- |
| 0–7 s | Open the workshop with audio available and click **Quick Table**. “One real seat and three workshop regulars.” |
| 7–22 s | Hold and drag a parcel. Shake gently, then sharply. Let the audience hear the different impacts and enable the visual clue if helpful. |
| 22–37 s | Unwrap a parcel or choose an opponent’s revealed gift. Let the reveal show the physical object and score. |
| 37–52 s | Show a tug from a real match. Time a pull as the marker reaches gold. Show the gift transfer or the defender keeping it. |
| 52–60 s | Open **Behind the Workshop**. Point out live WebSockets, the current room and the saved checkpoint. “The server decides who gets the gift.” |

Turn order and steals vary. If recording the demo, use a live battle from the same session or a clearly labeled cut from another real match.
