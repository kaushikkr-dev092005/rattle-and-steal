# Rattle & Steal

**Shake it. Guess it. Steal it.**

A four-seat holiday gift exchange for browsers. Lift a wrapped parcel and shake it to hear what's inside. Unwrap it or challenge another player to a three-second tug-of-war. The best two-gift haul wins.

Built for Netlify Unwrapped 2026, Week 1 Games, using **Netlify Server**. Quick Table starts with three named bots. Play Online matches real players and fills open seats after a countdown. Private Tables use shareable links and a host-controlled start. Players can join as guests with optional nicknames.

## Local play

Use Node.js 24 and npm. From the project root:

```sh
npm ci
npm run dev
```

Open **http://localhost:8888**. The command builds Vite, then serves the bundle and the actual Netlify Server handler through Netlify CLI. Blobs writes go to Netlify Dev's local sandbox. Refresh after running `npm run build` to pick up browser changes. Restart Netlify Dev after editing imported server files outside `netlify/server/`.

Hold and drag a parcel with a mouse or touch. For keyboard play, focus a parcel button and choose **Shake** or **Unwrap**. To steal, select a revealed gift and choose **Try to steal**. During a battle, tap **Pull** or press **Space** as the marker crosses the gold band. Settings include independent audio levels, visual sound cues, reduced motion and graphics quality.

## Features

- **Shake your actual phone.** Tap **Enable phone shake**, then shake the phone. The server still decides the clue. Each gift has a material, weight, hollowness and number of loose pieces, and the browser synthesizes its rattle with Web Audio, so glass, wood and metal sound different. Phones also vibrate. [Details](docs/rules.md)
- **AI table-mates and themed gifts.** Bots trash-talk and bluff about what they heard, and a private-table host can type a theme such as "90s nostalgia". The Netlify AI Gateway writes the words and gift descriptions ahead of time. The server validates everything and keeps every score and decision. [Details](docs/architecture.md)
- **Latency-fair tug-of-war.** Clock sync and server-verified press timestamps let a player in Delhi and one in Frankfurt compete evenly. Add `?debug=1` to see the numbers.
- **Redeploy resilience.** If the server is swapped mid-match the game shows a banner, freezes the clocks and resumes the same seats. The Private Table lobby shows a QR code for joining from a phone. [60 to 90 second demo script](docs/demo-script.md)
- **Heist Globe and replays.** `/globe` is a live public wall of steals. Players who opt in appear only as their country. Every finished match has a read-only replay and a saveable **Heist of the Match** card.
- **Crowd mode.** Watch any public or private table, send emotes, predict tugs and climb the fans' leaderboard. Spectators never affect the game.

Every feature has a flag, for example `FEATURE_CROWD=0`. See [Release](docs/release.md) for the full list and the environment variables.
## What runs on Netlify Server

| Netlify API | Gameplay |
| --- | --- |
| Standalone request handler | One long-lived Node.js instance manages public, private and Quick Table rooms. It owns turn clocks, hidden contents, bots, inventories and results. |
| `upgradeWebSocket(request)` | Native WebSockets carry game actions, authoritative room views, private shake cues and live battle tension. |
| `onStart` | Initializes the Blobs store, loads bounded checkpoints and makes their seats eligible for recovery. |
| `onShutdown` and `getWebSockets` | Freeze room timers, checkpoint live tables, notify clients and close connections with service-restart code 1012. |
| `onHealthCheck` | Reports room and socket utilization, battle counts and queued checkpoint work to the platform. |
| Netlify Blobs | Stores private versioned room checkpoints and completed match results, event logs and per-match statistics. |
| `context.geo` | An optional city or country goes on a private shipping tag. The default destinations are fictional. |

The browser renders and plays the game. A long-lived server decides what happens and sends each browser only its authorized view. The same engine runs across all modes.

[Server documentation](https://docs.netlify.com/build/server/) · [Real-time API](https://docs.netlify.com/build/server/real-time/) · [Lifecycle](https://docs.netlify.com/build/server/lifecycle/)

## Release and verification

- [Deployment steps and the 60-second demo](docs/release.md)
- [Architecture and known limitations](docs/architecture.md)
- [Game rules, clues and scores](docs/rules.md)
- [Tests and recorded performance](docs/testing.md)
- [Asset and license records](docs/assets.md)
- [Development checklist](docs/checklist.md)

The current workspace has been tested locally. Production deployment remains pending because the Netlify CLI has no authenticated session or linked project.
