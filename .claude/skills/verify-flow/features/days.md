# Days

The date button opens a calendar. Any day opens with whatever Flow saved for it, past or ahead. Opening a day never scans.

## Sub-features

- `day-ahead` opens tomorrow with its saved plays and the normal board (no results, no Grade button).
- `day-empty` says there is no scan yet for a day with nothing saved. Only the Scan button starts one.
- `day-quick` has Yesterday, Today and Tomorrow buttons.

## Driving it with verify.mjs

- **All of it.** `node $V run days`. Four `ok days:` lines. Proof: `days-tomorrow.png`, `days-no-scan.png`.

## Gotchas

- The demo has one game tomorrow (BOS @ ORL) and nothing after that.
- Never press Scan here: it reaches real sources.
