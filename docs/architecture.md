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