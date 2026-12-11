# Design

"Evening on Crete". Purrfolio's look is its own; each rescue adds its name and logo in the footer.

## Colours

Defined in `web/src/styles/base.css`.

| Token | Value | Use |
|---|---|---|
| `--ground` | `#f2f7f8` | page background |
| `--ink` / `--ink-soft` | `#22343d` / `#4c5c64` | text / secondary text |
| `--purple` | `#5540a5` | cat names, island, focus rings |
| `--sea-deep` / `--sea` / `--foam` | `#0b6870` / `#0f7f88` / `#8fe3e0` | buttons, hover, waves |
| `--night` / `--dusk` / `--rose` | `#a29bfd` / `#d7a5ec` / `#fc97d1` | the sky, nowhere else |
| `--sun` / `--shell` | `#ffe7a6` / `#fee9fb` | sun, arrow, selected text / snow |
| `--tile` | `#dfeaed` | quiet buttons, photos while loading |
| `--danger` | `#a12b3c` | errors, deleting |

Light only. Text reaches at least 4.5:1. The white logo on the sky is a logotype.

## Type

Fredoka (600) for headings, buttons, navigation and cat names. Poppins (400, 600) for everything else. Both are bundled.

## Layout

- Phone first, 20 px at the edges. Reading pages are up to 760 px wide, the gallery up to 1080 px.
- The gallery has two columns (four from 720 px). Every second column hangs 36 px lower.
- Photos have 14 px corners and no box. On the cat page they run from edge to edge.

## Ornament

- **Sunset** (`Sunset.tsx`): flat layers, like cut paper. Only on the gallery.
- **Waves** (`WaveEdge.tsx`, `SeaLink.tsx`): the lower edge of a cat's photos, and the sea at the bottom of the cat page, which is the button "Ask about Luna".

## Rules

- No pills, chips, tags or badges. A status is a word in a line of text.
- No words that are coloured and underlined.
- No gradients, no glass, no cards around content.
- No small label above a heading.
- An unknown fact reads "we don't know yet", in normal weight.
- Icons are drawn as SVG, with round ends.

## Motion

- Only `transform` and `opacity`, under 300 ms, with `--ease-out` (or `--ease-drawer` for sheets).
- Buttons and links shrink to 0.97 when pressed. Hover effects only where there is a mouse.
- None with `prefers-reduced-motion`.
