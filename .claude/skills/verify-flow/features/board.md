# Board and play detail

The day's plays with their evidence and price. A user narrows the list, opens a play, and can enter the price their Betway app shows.

## Sub-features

- `board-list` shows every play for the day.
- `board-filter` narrows by league.
- `play-detail` opens a play in the middle of the page: score, last 10 games, prices, arrows, Star and Dismiss.
- `my-price` uses your Betway price in place of the backup book, and Clear undoes it.

## How to get to it (user POV)

- Open Flow. The board is the first page.
- Press `Board` in the top bar.
- Press a play to open its detail.

## Driving it with verify.mjs

Preconditions: the baseline in [README.md](./README.md).

- **All of it.** `node $V run board`. Eight `ok board:` lines.
- **Filter.** `League` group, `NBA` button. Mika Laine disappears and Jordan Hale stays. Proof: `board-nba-only.png`.
- **Detail.** Press Jordan Hale. The dialog has the `Last 10 games` heading. X, Esc or a click outside closes it. Proof: `board-detail.png`.
- **Arrows.** Left and right follow the list order. Closing puts focus on the last play seen.
- **Dismiss.** Shows the next play; `Undo` in the dialog brings the play back. Proof: `board-dismissed.png`.
- **Price.** Denver Nuggets, type `-125` in `Betway price`, press `Use this price`. The dialog says `Using your Betway price` and `/api/board` returns -125. Proof: `board-my-price.png`.
- **Clear.** Press `Clear`. The API returns the book price, -150.

## Gotchas

- The list of games can include real games, because the API fetches the public schedule. Assert on the six demo plays only, never on the games count.
- Player plays also send the line, which can make Flow look up real game logs for a made-up player. Test prices on a moneyline.
- Not driven yet: search, Add a play, Rescan. Rescan reaches real sources.
