# My record

The user's own bets and how they turned out.

## Sub-features

- `log-bet` saves a play at the price shown.
- `record-csv` exports the bets.
- `remove-bet` takes one back off.

## How to get to it (user POV)

- Press `I bet this` in a play.
- Press `My record` in the top bar.
- Press `Spreadsheet` on that page.

## Driving it with verify.mjs

Preconditions: the baseline in [README.md](./README.md).

- **All of it.** `node $V run record`. Three `ok record:` lines.
- **Log.** Open Mika Laine, press `I bet this`. My record lists it at +105 as Waiting and the API has one more pending bet. Proof: `record-waiting.png`.
- **Export.** `/api/record.csv?view=picks` contains Mika Laine.
- **Remove.** Press `In My Record` on the play. The pending count goes back.

## Gotchas

- On the desktop the button reads `In My Record`. On the phone it reads `In My record`.
- Buttons named `My record` also match `Save to My record`. Look inside the `Pages` navigation.
- Not driven yet: the Log a bet dialog, editing a bet, and grading.
