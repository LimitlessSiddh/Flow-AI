# Flow verification map

The maintained list of what to prove in Flow and how. Find the feature you changed, then run its journey.

## Baseline

- `verify.mjs up` has just run and `verify.mjs doctor` passes.
- Six demo plays: Boston Celtics, BOS @ ORL, Denver Nuggets, Jordan Hale, Cole Ridley and Mika Laine (the only NHL one).
- Every journey puts back what it changes, so they can run in any order and more than once. After a FAIL the data may
  be half-changed: run `down`, then `up`, before trusting another result.

## Reporting

- Name the journey and attach its screenshot.
- A path you couldn't reach is "not verified", with the reason. Don't prove it through a different path.

## Features

- [Board and play detail](./board.md): filters, evidence, your Betway price
- [Prop type, position and side](./filters.md): options per sport, counts, switching sports
- [Days](./days.md): open tomorrow or any day, never scans by itself
- [Your sportsbook](./book.md): which plays your book has, switching books
- [Starred](./starred.md): star, keep, final list
- [My record](./record.md): log and remove a bet, spreadsheet
- [Research](./research.md): tested claims, a running paper test, notes, new claims
- [Climb to $1M](./climb.md): levels, parlays, cashing out, undo
- [Scorecard](./scorecard.md): model results and filters
- [Phone app](./phone.md): layout, play screen, tabs
