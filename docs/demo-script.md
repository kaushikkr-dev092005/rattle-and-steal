# Demo script (60 to 90 seconds)

The point of the demo: the server decides everything, a phone is the controller, and the table survives the server being swapped out mid-match.

## Before you start

- Open the deployed site on a laptop with sound on. Have a phone ready. For the restart beat, choose one:
  - **Real redeploy:** have a trivial commit ready to push, or the Netlify "Trigger deploy" button open in another tab.
  - **Demo endpoint (no redeploy needed):** set `DEMO_MODE=1` and `DEMO_SECRET=<16+ random chars>` in the site's environment and redeploy once. Keep this ready in a terminal:
    ```sh
    curl -X POST -H "x-demo-secret: $DEMO_SECRET" "https://<site>/api/__demo/graceful-restart?hold=4000"
    ```
    It runs the same checkpoint, notify and close-with-1012 path as a real shutdown, without exiting the process. `hold` keeps the server away for that many milliseconds (at most 15,000) so the banner is visible.
- Unset `DEMO_MODE` after the demo. The endpoint answers 404 without it.

## Script

| Time | Do | Say |
| --- | --- | --- |
| 0 to 8 s | Click **Quick Table** on the laptop. | "One real seat, three bots with attitude. Notice their table talk." |
| 8 to 25 s | On the **phone** (or laptop with the table link), tap **Enable phone shake**, select a parcel and physically shake it. | "I'm shaking my actual phone. The server judges every shake and decides the clue. Glass, wood and metal sound different. It is all synthesized live." |
| 25 to 40 s | Unwrap a gift, then challenge a revealed gift. Pull as the marker crosses gold. Show `?debug=1` if you opened it. | "The tug is latency-fair. The server checks my timestamp against what my connection can explain, so Delhi and Frankfurt compete evenly." |
| 40 to 50 s | **Mid-battle**, trigger the restart (deploy or `curl`). | "Now I swap the server while the match is running." |
| 50 to 65 s | Point at the banner "Santa's elves are swapping the server... your table is saved." Note that the timer is frozen. | "The table was checkpointed and clients were told to come back with close code 1012. The clocks are frozen." |
| 65 to 80 s | The banner disappears. The same table, seat and battle continue with the same time left. | "Same seat, same battle, same time remaining. The new process picked it up from Blobs." |
| 80 to 90 s | Open **Behind the Workshop**, or `/api/health`, and finish the match. | "Native WebSockets and lifecycle hooks on Netlify Server decide who gets the gift." |

## Optional extras

- **Join by phone:** create a **Private Table**, point the phone camera at the QR code in the lobby (generated in the browser, no external service), and join in seconds.
- **Theme:** as the host, type "90s nostalgia" into the theme box before you press Start. The gifts are renamed and re-sounded, the points stay the same. This needs the AI Gateway to be active.

## If something goes wrong

- Banner stays up: the server is still starting. The client retries for about a minute, then shows **Retry connection**.
- Endpoint returns 404: `DEMO_MODE` is not `1`, the secret is under 16 characters or the header does not match.
- No sound on the phone: tap once anywhere to unlock audio, and check the silent switch.
