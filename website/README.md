# Nexora website

A static marketing site for Nexora. Plain HTML, CSS and JavaScript: no build step, no dependencies,
so it can't affect the Forge app next to it.

## Run it

```powershell
cd D:\Projects\Nexora\website
npx serve .
```

Open the address it prints (usually http://localhost:3000). Deploy by uploading the folder to any
static host (GitHub Pages, Netlify, Vercel, Cloudflare Pages).

## Design rules (20 Dec, round 3)

1. Sections from "The pattern" to the footer are the original layouts and copy, in the current palette.
   The hero, the wordmark, the colours and the glow are from the current look.
2. No thread wraps sections or crosses text. Each diagram keeps its own thread: 1.5px strokes,
   coral dashes = missing evidence, green = verified.
3. One cursor light for the whole page (`js/atmosphere.js`): one fixed layer, one pointer listener,
   one animation frame loop. It writes `--mx`/`--my` on `:root`; panel hairlines and diagram nodes
   brighten from the same values. Off on touch and with reduced motion (the hero glow stays).
4. The lavender Recurrence matching panel is the only solid light block. No pure black surfaces.
5. Every section headline is one size and one weight. Emphasis is whole words (only the hero's "proof.").
6. One reveal: fade with a 10px rise, 500 ms, 60 ms stagger, once.
7. Colour means status. Illustrative data is always labelled. Never claim a capability that isn't implemented.

## Thread grammar (`.th-*` classes in `css/site.css`)

| Class | Means |
| --- | --- |
| `.th-node` | an incident |
| `.th-path--loop` | a recurrence |
| `.th-ring` / `.th-x` | a match or shared cause |
| `.th-fray` + `.th-fray--2` | missing evidence |
| `.th-ok` | a verified resolution |

All strokes render at 1.5px whatever the SVG's scale (`vector-effect: non-scaling-stroke`).

## What's where

| Path | What it is |
| --- | --- |
| `index.html` | All sections and the icon set (24 grid, 1.5 stroke, outline only) |
| `css/site.css` | Palette tokens, type scale, thread grammar, every section, responsive rules |
| `js/site.js` | Hero thread intro, the reveal, How-it-works thread, dashboard charts, the ENG-41 star |
| `js/atmosphere.js` | The site-wide cursor light, panel edge light and node glow |
| `assets/img/mark.svg` | Favicon: the loop mark |
| `assets/fonts/` | Poiret One (display), Jost (body), JetBrains Mono (labels), all SIL Open Font License |

## Behaviour

- The headline is visible from first paint. The hero thread draws itself in 1.1 s, once per session.
  "Skip intro" or Escape finishes it; "Replay intro" in the footer plays it again.
- `prefers-reduced-motion` shows everything already drawn and turns the cursor light off.
- The star in "What the ticket doesn't say" opens with click, Enter or Space; Escape closes it.
- All numbers come from the ShopLine demo data in `src/shared/seed-data.ts` and are labelled
  illustrative (match 0.90 = 0.45 service + 0.35 symptoms + 0.10 text; completion = Done / all fixes;
  verification = Verified / Done).
