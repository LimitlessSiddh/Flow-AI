# Starred

Where starred plays are compared and cut down to a final list for the day.

## Sub-features

- `star` adds a play from the board.
- `details` opens a play's evidence in the middle of the page, with arrows, Keep and Scratch.
- `keep` moves it to the final list.
- `unstar` takes it off the page.

## How to get to it (user POV)

- Press the star on a board row or in the play detail.
- Press `Starred` in the top bar.

## Driving it with verify.mjs

Preconditions: the baseline in [README.md](./README.md). Cole Ridley is not starred.

- **All of it.** `node $V run starred`. Five `ok starred:` lines.
- **Star.** `Star Cole Ridley` on the board, then open Starred. Its row is under `To review`.
- **Details.** Click the row (not its box or buttons). X, Esc or a click outside closes it. Proof: `starred-details.png`.
- **Keep.** Press `Keep` in that row and reload. It is still in `Final list` and the API says stage `list`. Proof: `starred-final-list.png`.
- **Unstar.** `Unstar Cole Ridley` on the board. It leaves the final list.

## Gotchas

- One Boston play starts out starred by the demo data, so the count is never zero.
- Not driven yet: Scratch, Clear all, Undo, ticking several, the goal, Save to My record, Copy.
