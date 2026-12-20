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

## Design rules (from the 20 Dec design audits, rounds 1 and 2)

1. The Recurrence Trace thread is the identity. If it isn't the thread or evidence, it needs a reason to exist.
2. Colour means status. Verified `#7FC8A9`, Overdue `#E5B36F`, Unverified `#E58A72` only for those states.
3. Every effect explains something. Speed beats spectacle.
4. Nothing under 12px; secondary text is Ash Grey raised to `#9C9DA8` (AA on every panel).
5. Illustrative data is always labelled. Never claim a capability that isn't implemented.
6. One continuous thread runs the whole page. Section graphics are stops on it; no section starts a thread from nothing.
7. One hue family: violet-black base `#08080F`, panels `#11101F`–`#16152A`, Shadow Violet borders (no white alpha),
   secondary text `#A9A7BD`. Lavender gradient only on key headline words and the thread. No glow on headline text.
8. Glass (translucent, 10px blur, gradient hairline, sharp corners) only on evidence panels: ladder, match,
   timeline, proof. Fallback is solid `#12141B`. No hexagons anywhere.
9. The NEXORA wordmark is original monoline SVG (`#i-word` in `index.html`), same stroke as the thread.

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
| `js/site.js` | Hero thread intro, How-it-works thread, dashboard charts, the ENG-41 unfold |
| `js/thread.js` | The page thread: hero → recall → how it works → ENG-41 → green under the closing headline, two ambient strands with parallax, brightening near the cursor |
| `js/atmosphere.js` | Low-intensity cursor light, hero only (off on touch and reduced motion) |
| `assets/img/mark.svg` | Favicon: the loop mark |
| `assets/fonts/` | Unbounded, Instrument Sans, JetBrains Mono (all SIL Open Font License) |

## Behaviour

- The headline is visible from first paint. The hero thread draws itself in 1.1 s, once per session.
  "Skip intro" or Escape finishes it; "Replay intro" in the footer plays it again.
- `prefers-reduced-motion` shows everything already drawn, and the page thread is static.
- The page thread is rebuilt from the real positions of each section on load, font load and resize.
  Ambient strands warm to coral near missing evidence and settle green at the close. Touch devices get
  no cursor response; phones hide the ambient strands.
- Opening ENG-41 ("What the ticket doesn't say") frays the page thread to its right. Enter, Space and
  Escape work on it.
- All numbers come from the ShopLine demo data in `src/shared/seed-data.ts` and are labelled
  illustrative (match 0.90 = 0.45 service + 0.35 symptoms + 0.10 text; completion = Done / all fixes;
  verification = Verified / Done).
