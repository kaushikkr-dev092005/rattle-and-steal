# Game rules

Four players trade gifts over two rounds. Each round begins with five mysterious parcels and a fresh random turn order. You keep one gift from each round.

1. On your turn, inspect up to two distinct parcels. Hold and drag one to hear it. Choose **Shake** for a keyboard or touch-friendly alternative. A previously inspected parcel can be shaken again before the turn ends.
2. Select any unopened parcel to unwrap it, or contest another player's revealed gift from this round. Each gift can be contested at most twice.
3. A tug lasts three seconds. Press **Space** or tap **Pull** near the gold zone once per beat. Better timing produces stronger pulls. The defender keeps the gift on equal force.
4. The loser must pick an unopened replacement. The next turn begins after both players hold a gift. When the server clock expires for a choice, the server opens an eligible parcel.
5. The extra parcel is discarded. Once both rounds finish, the highest combined value wins. Players on equal winning scores share the victory.

Wrapping is independent of value. Sounds overlap. Bright clicks can mean an heirloom, a bell or a jar full of sweets.

| Gift | Points |
| --- | ---: |
| Golden pocket watch | 100 |
| Crystal snowflake | 85 |
| Antique music box | 75 |
| Golden bell | 70 |
| Silver coins | 60 |
| Perfume bottle | 50 |
| Candy jar | 40 |
| Wooden toy | 30 |
| Ceramic mug | 25 |
| Woolen socks | 15 |
| Empty tin | 5 |
| Lump of coal | -10 |

## What a shake tells you

Shaking a parcel sends a private cue to the shaker only. Besides the written clue, the cue carries an acoustic signature that the browser turns into sound with Web Audio. No sample files are used. Each gift has an `acoustics` description. The server adds bounded noise before it reaches you: about 12% of the time the material is one the ear can confuse with the real one, the weight class can be off by one step about 18% of the time, hollowness varies by up to ±0.15, and the piece count by ±1. A parcel keeps the same noise for the whole match, so shaking it again does not average the noise away.

| Gift | Material | Weight | Hollowness | Loose pieces |
| --- | --- | --- | ---: | ---: |
| Golden pocket watch | metal | medium | .30 | 5 |
| Crystal snowflake | glass | light | .45 | 1 |
| Antique music box | wood | heavy | .80 | 3 |
| Golden bell | metal | medium | .90 | 2 |
| Silver coins | metal | heavy | .20 | 8 |
| Perfume bottle | glass | medium | .60 | 1 |
| Candy jar | glass | heavy | .50 | 7 |
| Wooden toy | wood | medium | .35 | 2 |
| Ceramic mug | ceramic | medium | .70 | 1 |
| Woolen socks | plush | light | .00 | 1 |
| Empty tin | metal | light | 1.00 | 1 |
| Lump of coal | stone | heavy | .05 | 3 |

Glass rings high, inharmonic and long. Metal is bright. Wood is low and short. Ceramic sits between wood and glass. Stone is dull and dense. Paper and cardboard are filtered noise. Plush is a near-silent thump. Heavier objects ring lower. A hollow body adds a low resonance. More pieces mean more impacts, and a harder shake is louder and brighter.

**Phone shake.** On a phone, tap **Enable phone shake** (iOS asks for motion permission after the tap). Select a parcel, or shake right after inspecting one, and physically shake the phone. Your phone can send at most 8 shakes a second. The server still validates every shake, enforces your turn and the two-inspection limit, and decides the cue. With sound off, or with visual cues on, a small bar meter pulses in place of the sound. Phones that support vibration also buzz once per impact. Turn that off in Settings. It is off automatically while reduced motion is on.
## Table-mates and themed gifts

Bot opponents trash-talk in short lines and sometimes claim what they heard. About half of those claims are true and half are bluffs, and the server decides which. Treat them as table talk. A claim names only a kind of sound, never a parcel. Bots play exactly as before.

On a private table the host can type a theme such as "90s nostalgia" before pressing Start. The workshop then renames the twelve gifts and writes new sound clues and rattles for them. Points never change: the best gift keeps the highest value, and the worst keeps its dud score. If the theme cannot be used or the model is slow, the table plays with the classic gifts.
## Fair pulls

Your pull is timed by when you pressed, not when the server heard about it. The server measures your connection and allows up to 150 ms of lag compensation. Players in Delhi and Frankfurt compete on equal terms. The marker's speed changes from beat to beat, so watch the marker, not the clock.
## The Heist Globe and replays

Every steal draws an arc on the public Heist Globe at `/globe`. Places are invented towns unless a player chose to share their country, and then only the country appears. When a match ends you can save a card of the match's most dramatic tug and copy a link to a replay of its timeline.
## Watching

Anyone can watch a public or private table: pick **Watch a table** on the menu, or open a link ending in `?watch=CODE`. Fans send emotes, make a prediction before each tug and collect points for being right. Everyone at the table sees the crowd's energy, and the 3D table fills with floating emotes. Watching never changes the game.