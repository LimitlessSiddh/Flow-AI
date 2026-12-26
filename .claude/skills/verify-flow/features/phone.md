# Phone app

The separate layout Flow uses on a screen 640 px wide or less.

## Sub-features

- `phone-fit` has no sideways scroll.
- `phone-play` opens a play full screen and stars it.
- `phone-tabs` opens every page from the bottom bar.

## How to get to it (user POV)

- Open Flow on an iPhone held upright.

## Driving it with verify.mjs

Preconditions: the baseline in [README.md](./README.md). Mika Laine is not starred.

- **All of it.** `node $V run phone`. Five `ok phone:` lines.
- **Fit.** The board is no wider than the screen. Proof: `phone-board.png`.
- **Play.** Tap Mika Laine, tap `Star`. The button becomes `Unstar` and the API has it saved. Proof: `phone-play.png`.
- **Tabs.** Starred lists it, then My record, Research, Scorecard and Board each show their heading.

## Gotchas

- The phone app has its own components in `apps/web/src/mobile`. A desktop journey passing says nothing about it.
- Only the board is checked for sideways scroll.
- Use `look "Scorecard" --phone` to see another page at phone size.
