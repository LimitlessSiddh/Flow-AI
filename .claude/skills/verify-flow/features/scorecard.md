# Scorecard

Whether Flow's model is right, and which kinds of plays to trust.

## Sub-features

- `scorecard-summary` shows the overall record.
- `scorecard-sport` narrows it to one sport.

## How to get to it (user POV)

- Press `Scorecard` in the top bar.

## Driving it with verify.mjs

Preconditions: the baseline in [README.md](./README.md).

- **All of it.** `node $V run scorecard`. Two `ok scorecard:` lines.
- **Summary.** The record on screen equals `/api/scorecard`. Proof: `scorecard-all.png`.
- **Sport.** Press `NHL` in the `Sport` group. The record changes to the API's NHL record. Proof: `scorecard-nhl.png`.

## Gotchas

- This proves the page shows what the API computed. Whether the maths is right belongs to the unit tests in `packages/core`.
- Records use an en dash (205–215), not a hyphen.
- Not driven yet: time range, My bets, group details, model versions.
