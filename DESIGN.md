# Design

Calm, warm and credible. The cats' photos bring the colour. One pen stroke, which turns into a sleeping cat, gives the app its character. Each rescue adds its name and logo.

## Colours

Defined in `web/src/styles/base.css`. Colour appears only as a small accent.

| Token | Value | Use |
|---|---|---|
| `--ground` | `#f7fafb` | page background |
| `--ink` / `--ink-soft` | `#22343d` / `#566870` | text / secondary text |
| `--pink` / `--pink-pale` | `#e07fb3` / `#fbe1ee` | the line / selected text |
| `--purple` | `#5540a5` | the word Purrfolio, focus rings, hover on links |
| `--sea` / `--sea-deep` | `#0f7f88` / `#0b6870` | buttons, the chosen drawing / hover |
| `--tile` / `--line` | `#e6eef1` / `#d7e2e6` | quiet buttons, photos while loading / rules between facts |
| `--footer` | `#eff4f6` | the footer, halfway between ground and tile |
| `--danger` | `#a12b3c` | errors, deleting |

Light only. Text reaches at least 4.5:1.

## Type

Poppins (400, 600) for everything, bundled. Cat names are ink, not coloured.

## Layout

- Phone first, 20 px at the edges. Reading pages are up to 760 px wide, the gallery up to 1080 px.
- The gallery opens with one large cat and its story: the first available one with a description in the visitor's language. The others follow in two columns (four from 720 px).
- Photos have 14 px corners and no box. On the cat page they run from edge to edge.
- On the cat page photos are cropped to one height. A tap opens them whole and as large as the screen allows, small photos enlarged too, on a dark ground (`PhotoViewer.tsx`): swipe between them, "2 / 3" top left, the X top right. With a mouse there are round arrows at the sides and the arrow keys; the cursor over a photo is a magnifier. Escape, a tap beside the photo and the back gesture close it (opening adds a history entry). It fades in in 200 ms, the photo grows from 0.96; reduced motion keeps only the fade. Videos and drawings do not open.
- On the cat page the button "Ask about Luna" stays at the bottom of the screen while the page scrolls, and settles above the footer at the end. "New cat" does the same on a rescuer's list, "Invite" on the team.
- "New cat" asks before it is left once something is filled in or chosen: "Discard this cat?" with "Keep editing" first and "Discard" quiet below, in a sheet. The back arrow, the back gesture (an extra history entry catches it) and links to other pages of the app ask; reloading or closing gets the browser's own warning. An untouched form, or one changed back, is left at once; after saving, back leads to the list.
- A rescuer's cat is a list of facts. A tap on one opens a sheet with that one question, and the answer is saved at once. What is missing comes first.
- Photos, videos, uploads and the tile that adds more are squares in two columns. An upload says in words how far it is.

- Admin pages are plain lists: a name in semibold, softer lines below it, an arrow if it leads on. What an admin can do for a person are quiet buttons below the facts. Anything that takes something away asks first, in a sheet that says what will happen.
- Search filters while typing. The search and the choice next to it stay in the address, so that going back keeps them.
- The history is sentences ("Anna changed Luna") with the new value and the old one in brackets. Long texts are cut to two lines and open on a tap.
- A cat's text in the other language appears translated, followed by one soft line: "Translated automatically." and a semibold text button "Show original". The gallery's first cat shows the translation without that line; its page has it.

## Ornament

- **The line** (`CatLine.tsx`): under the gallery's heading. Only its straight parts stretch.
- **The wave** (`WaveEdge.tsx`): the line again, along the lower edge of a cat's photos.
- **The progress line** (`ProgressLine.tsx`): the line once more. It turns pink from the left, as far as a profile is filled in, next to the words that say so.
- **Drawn cats** (`web/public/drawings`): nine coats, for cats without a photo. The rescuer chooses one. Soft walls, flat colour. The first real photo replaces it.

## Rules

- No header illustration, no areas of strong colour in the interface.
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

## Loading and long forms

While something loads, quiet `--tile` outlines stand where the content will be. A request that takes longer than 15 seconds shows the problem page. Trying again keeps that page, with a bar running along the button. "New cat" shows only what the gallery needs; everything else is folded away with a count of its answers. A cat's own page has the same parts in the same order.

Chosen photos and videos are shown right away, straight from the phone.

## Top bar

One bar for all pages, with Purrfolio on the left and the links on the right. Its content is as wide as the gallery everywhere, so nothing in it moves when the page changes. A rule in `--line` runs below it across the whole screen. The current page's link is in full ink and wears two pink cat ears; the others are softer. The back arrow stands below it, in line with the content.

## Footer

Across the whole screen in `--footer`, with a rule in `--line` above it. The rescue's name in semibold, then its links, in one line where they fit. On a short page it stands at the bottom of the screen; on a long one it follows the content.

## Back

The arrow leads to the page above: from a list to the gallery, from a cat to the list it was opened from. It never leads to a page that only happened to be open before, like the account.
