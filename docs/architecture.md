# Architecture

## Runtime and trust boundary

Vite builds the React browser app and lazy-loads the React Three Fiber scene on entry to a match. Zustand stores preferences and public room views. Three.js spring and animation updates and live battle tension use mutable render data. The Web Audio engine synthesizes its impacts, ambience and music locally from bounded inputs.

`netlify/server/index.ts` is the standalone Netlify Server handler. It accepts upgrades on `/api/socket`, serves the sanitized inspector response on `/api/health`, and registers the platform lifecycle hooks. `[server.scale]` uses a maximum of one instance. Each room exists in one process.

The Workshop manager applies per-address admission and upgrade limits and per-socket message limits. It verifies origin, message size and version, validates shapes with Zod, binds a socket to a seat, and retains a bounded action ID history. Each move carries its current phase revision. Private invitations are table addresses. Reconnect credentials use 256 random bits and only their hashes are persisted. The browser keeps the credential scoped to its tab session storage.

## The exchange

The match engine makes deterministic decisions from a private HMAC-based draw stream. Each round independently shuffles order, gift contents and wrapping. The server's catalog is imported by the engine alone. The Vite build rejects imports from server-only directories. Each public unopened slot serializes its slot, wrapping and contest count. When a player shakes, the current seat receives a private WebSocket response with randomized, bounded synthesis parameters and a shared acoustic description. A successful reveal adds the public treasure to the room state. Analysis of clues remains possible by design.

The engine schedules the next relevant event in each room. Ordinary actions and turns have no simulation loop. Active stealing battles run an approximately 25 Hz update while players receive interpolated presentation. Four 750 ms beats each accept one input per participant. The server measures an application-level clock round trip and subtracts up to 85 ms in one-way compensation, determines scoring from receipt times, and moves ownership on the server. Defender wins a tie. Temporary bot control is assigned at turn or battle entry or after the active player drops during an ordinary turn.

## Recovery

Room checkpoints use a versioned schema and store the match, deadlines, accepted action history and token hashes. A serialized, coalescing write queue persists checkpoints on meaningful transitions. Completed matches write a stable result key with the event log and a per-match statistics record. A small number of bounded retries handles intermittent storage errors. Expired room keys are removed during routine cleanup or recovery.

Startup bounds checkpoint loading to 1.8 seconds. A recovered room stays dormant until a participant returns. First access refreshes it using a strong read. Existing deadlines are then evaluated against the server clock. On graceful shutdown the manager stops new actions and timers, requests a checkpoint for each active room, gives the write queue a short head start and closes clients with code 1012. The browser uses exponential backoff while keeping its last snapshot visible. A new process can restore only the most recent successful checkpoint.

The local room capacity is 80 and the process admits up to 320 sockets. Active and lobby rooms have a nine-minute retention window refreshed on a meaningful update. Results expire four minutes after the last update. These are application limits. Platform limits depend on your Netlify plan.

## Known limitations

- The title uses a pointer-responsive 3D depth mesh textured with the workshop illustration. Matches render the table, parcels and treasure models as full 3D geometry over a baked room backdrop.
- The 3D scene uses procedural meshes, textures and a synthesized soundscape. It ships without a GLB, KTX2 or external sample pipeline.
- Match length varies with decisions. Quick Table is often shorter than two minutes because bot turns resolve faster than human turns.
- One Server instance owns live rooms. Shared cross-instance state and rolling-deploy fencing would be needed for a larger deployment. A crash during a pending Blobs write can return clients to the previous checkpoint.
- Persistent statistics are stored as per-match aggregate records. Their site-wide rollup, full replay playback, spectator mode and global leaderboards are outside this release.
- Production routing, cloud Blobs and lifecycle behavior require a live authorized Netlify project. The Windows Netlify Dev restart rehearsal exercises durable checkpoints. The hosted SIGTERM hook still needs a live verification.

## Feature flags

Every optional feature has a flag. The server reads `FEATURE_<NAME>` environment variables (`FEATURE_ACOUSTICS`, `FEATURE_PHONE_SHAKE`, and later phases add their own) and accepts `0/false/off/no` and `1/true/on/yes`. The result is sent to browsers in `READY.features`, so a flag can be changed in the Netlify UI and a redeploy without code changes. A browser that connects to a server without `features` treats everything as off. Defaults live in `shared/features.ts`.

## Phone shake and procedural rattle (phase 1)

Protocol changes are additive and stay on `v: 1`. `SHAKE_GIFT` gains an optional `seq`. `GIFT_SOUND_CUE.cue` gains optional `intensity` and `acoustic: { material, massClass, hollowness, pieces, seed }`. `READY` gains optional `features`. Older clients ignore the new fields and play the legacy cue.

- The server stays the only judge. It checks seat, turn, phase revision and the two-inspection limit, applies the existing 105 ms per-socket shake limit and the 34 messages per second socket limit, and rejects malformed intensities. The browser only reports how hard it shook.
- The acoustic noise comes from a separate HMAC stream keyed by match seed and gift, never from the match draw counter. Shaking can therefore not change which gifts or turn orders a match produces.
- The cue goes only to the shaking socket. `ROOM_STATE`, battle updates and any later public channel never contain acoustics. Tests assert this.
- `src/game/shakeDetector.ts` is a pure detector. It uses `acceleration` when available, otherwise high-passes `accelerationIncludingGravity`, takes the peak per 120 ms window, and normalizes it to 0-1. Pointer drag and the Shake button use the same `sendShake` path.
- `src/audio/rattle.ts` plans a rattle as a pure function of the signature, intensity and a seeded RNG (mulberry32). `engine.ts` plays the plan through the existing effects bus, so the audio sliders and mute apply. One rattle starts at most 36 voices.
## AI table-mates and themed gift packs (phase 2)

The model never decides anything. It writes words and gift descriptions ahead of time, and the server validates, clamps, filters and applies them.

- **Access.** `server/ai/client.ts` uses the official `@anthropic-ai/sdk` with no explicit key or base URL, so the AI Gateway's injected `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL` are used. The model is `AI_MODEL`, default `claude-haiku-5-5`. The SDK is imported lazily and only on the server. At startup the service logs which gateway variables are present (booleans only, never values). `/api/health` reports `ai.mode`, call counts and token usage.
- **Netlify Server and the gateway.** The AI Gateway documents variable injection for Functions, Edge Functions and the Preview Server and does not name Netlify Server. This is unverified and the gateway only activates after a production deploy. After the first deploy open `/api/health`. If `ai.mode` is `off` and all `ai.gateway` values are false, use the Function fallback (`netlify/ai-function/ai-complete.mts`, off by default and not part of the default functions directory, see `docs/release.md`). With no model path, banter uses canned lines and the theme box is hidden.
- **Bot banter.** Four personas (Hoarder, Chaos Uncle, Detective, Opportunist) keep the existing deterministic decision policy. Lines of at most 140 characters are written per persona and event (shake, reveal, steal, stealWin, stealLoss, win, lose, bluffTruth, bluffLie), cached by one of three variants in memory and Blobs for 6 hours, and picked with a stream that never touches `match.draws`. The same seed therefore gives the same game with or without banter (tested). Because the credit limit (Free: 90 credits/min) rules out per-turn calls, bluff claims are pre-written templates with a `{sound}` placeholder. The server decides per claim whether it is truthful and fills in the real sound phrase or a different one. The model never sees hidden state and a claim names only a sound family, never a parcel or slot. Nicknames are never sent to the model.
- **Themed packs.** A private-table host can enter a theme of at most 40 characters. The reply must be 12 gifts `{name, clue, material, massClass, hollowness, pieces}`, ordered most to least valuable. Slot *i* takes the value, rarity and 3D model of catalog gift *i*, so scores always come from the server's table. Replies are parsed, schema-checked, clamped, content-filtered, de-duplicated and rejected if any text is over length. One regeneration is allowed, then the default pack is used. The lobby shows `pending`, `ready` or `fallback`. Starting while a pack is pending waits for the model timeout at most.
- **Cost and safety controls.** `AI_ENABLED=0` kills all model calls. Calls have a 4 s timeout (`AI_TIMEOUT_MS`), small `max_tokens`, at most 8 calls per table, 20 per minute overall and 3 uncached themes per 10 minutes per host address. Themes are cached by normalized theme in memory and Blobs. Theme and model text is stripped of control characters, markup and template punctuation before use. The theme is passed to the model as a JSON string inside `<theme>` tags. Model text is rendered by React, which escapes it. Instruction-like and unsafe themes are rejected before any call.
- **Protocol (additive).** `SET_THEME { theme }` (host only, lobby only, 2 s per-socket cooldown), `RoomView.theme`, `GameEvent.kind: 'banter'`, and the `aiMates` and `themePacks` flags in `READY.features`.
- **Restart safety.** `match.theme`, `match.pack` and `match.banterId` are part of the checkpoint. A theme still pending after a restart becomes `fallback`. Model-written banter books are cache-only and fall back to canned lines.
## Latency-fair tug-of-war (phase 3)

Flag `FEATURE_FAIR_TUG` (default on). Compensation cap `TUG_MAX_COMP_MS` (default 150, maximum 300).

- **Clock sync.** The browser runs an NTP-style ping-pong over the existing `PING`/`PONG`: a burst of 9 pings 130 ms apart on connect and every 30 seconds. `shared/clock.ts` keeps the lowest-RTT half of the samples (at least 8 must arrive) and takes the median offset and RTT, plus the mean absolute RTT deviation as jitter. Presses are stamped only after a synced estimate exists.
- **Marker.** The marker position is a pure function (`shared/marker.ts`) of server time since the battle start and a seeded per-battle speed pattern. The pattern is one exponent per beat (0.78 to 1.32), drawn when the battle starts and sent publicly in `BattleView.speeds`. Browsers draw the marker predictively and the server recomputes it to judge every press. Bots aim with the inverse function, so their policy is unchanged.
- **Press verification.** `BATTLE_INPUT` gains an optional `ts`, the sender's estimated server time. The server accepts a claim only when its age (`received - ts`) is at most `min(maxComp, rtt/2 + 25 ms) + 25 ms`, where `rtt` is the server's own measurement of that connection. A claim up to 25 ms ahead of the server clock counts as now (clock-estimate error) and anything beyond is refused as a forgery. It also refuses non-finite stamps, non-fighters, presses claimed before the battle started, replays and anything within 120 ms of the player's previous press, and a second press in the same beat. A rejected press changes no state. The advantage a cheater can gain by lying is bounded by `maxComp + 25 ms`.
- **Settling.** Presses claimed before the end can arrive after it, so a fair battle waits `maxComp + slack` (175 ms by default) after `end` before it resolves. `BattleView.end` stays the public end, and the browser stops accepting presses at `end`.
- **Event log.** Every judged press, accepted or refused, is stored in `match.tape` with the claimed and the received timestamps (capped at 300 entries) and travels with the checkpoint and the archived result. It is never sent to clients.
- **Compatibility.** Old clients send no `ts` and are judged by the legacy receive-time rule (at most 85 ms of server-estimated compensation). With the flag off the legacy path is used for everyone and no pattern or grace is added.
- **Debug.** `?debug=1` shows rtt, offset, jitter, samples and the compensation the game would apply (`min(maxComp, rtt/2)`).