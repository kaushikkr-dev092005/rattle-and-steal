# Asset and license records

| Asset | Origin |
| --- | --- |
| `public/assets/workshop.webp` | Original built-in ImageGen artwork commissioned for this project, converted to WebP. |
| `public/assets/table-room.webp` | Original built-in ImageGen artwork commissioned for this project, converted to WebP. |
| `src/scenes/` | Original procedural meshes, textures and wrapping ornaments. |
| `src/audio/engine.ts` | Original Web Audio synthesis. All sound sources are generated in the browser. |
| Cinzel, Cormorant Garamond, DM Sans | SIL Open Font License 1.1. Distributed through the corresponding Fontsource packages. See the `LICENSE` files in each installed package. |
| Lucide icons | ISC license. See [Lucide license](https://lucide.dev/license). |
| `public/favicon.svg` | Original gift mark for the project. |

## Built-in ImageGen prompts

### Workshop title artwork

Use case: 3D stylized render, photoreal miniature game key art. Asset type: wide 16:9 full-bleed title-screen background for an original Christmas tabletop game. Create a high-end cinematic environment render, eye level just above the tabletop with a three-quarter front view. Composition is essential: LEFT 43 percent is very dark warm black-brown smooth falloff, nearly empty shadowy walnut workshop wall, suitable for superimposed cream text; all of the focal scene sits on the RIGHT 57 percent. Right foreground shows a weathered ornate dark walnut circular tabletop with a deep wine-red woven runner, grand cluster of exactly five large mysterious handmade holiday presents in antique cranberry-red, bottle green and kraft gold with embossed wrapping paper, plush golden woven ribbon, oversized bows, one blank parchment luggage tag and a wax seal. Large central burgundy red present with dramatic wide gold ribbon. Foreground wood has sharp natural grain. At right edge sits a slender brass candlestick with a warm flame, a few pine sprigs and an old sleigh bell. In the soft-focus background on the right, wood-frame frosted winter window at night with blue-gray snowfall, dark pine wreath with fairy lights, and fir garlands, amber bokeh. Provide dignified deep shadows and a directional warm rim light, authentic fabrics, realistic microtexture, hand built practical film set feel. Fill the frame to all edges, no exterior frame, no typography, no lettering, no people, no logos, no watermarks. Underexpose the whole left portion for highly readable overlay text, keep the presents clearly lit and visually dominant. Wide landscape.

### Workshop room backdrop

Wide cinematic game environment background, photoreal miniature Christmas workshop, evening, traditional wooden walls, warm brass lamps, fireplace on far left, a snowy frosted mullioned large window centered high at the back, warm bokeh holiday fairy lights and pine wreath to the right, a few softly silhouetted wooden chairs, handmade dark red and bottle-green textiles. Camera looking slightly down, idyllic atmospheric amber glow with cool night highlights, restrained shadows, authentic aged wood and real film lighting. Leave the entire bottom half clear and dark with just floor and shadows for a separate game-engine rendered tabletop to be composited in the foreground. No gifts, no table in foreground, no people, no letters, no text or logos. Wide 16:9 landscape.

## Heist Globe land data

The land mask in `src/scenes/landMask.ts` is derived from Natural Earth 1:50m land polygons (naturalearthdata.com), which are in the public domain, via the `world-atlas` package. It is rasterized once at half-degree resolution and stored as run-length rows (about 13 kB). No map data is fetched at runtime.
