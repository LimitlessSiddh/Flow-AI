# Climb to $1M

Where the parlay money is on a 13-level climb, the bet size for this level, and every parlay behind it.

## How to get to it (user POV)

- Press `Research`, then `Climb to $1M` in the switch at the top. The last side you had open is remembered.

## Driving it with verify.mjs

Preconditions: the baseline in [README.md](./README.md). The demo seeds a made-up climb on level 2 with one open parlay.

- **All of it.** `node $V run climb`. Six `ok climb:` lines.
- **Add and settle.** The saved parlay is read back from `/api/climb` in cents. Proof: `climb-level-done.png`.
- **Level up and undo.** The cash-out moves the balance, and Undo puts it back. Proof: `climb-level-up.png`.
- **Phone.** Nothing wider than the screen. Proof: `climb-phone.png`.

## Gotchas

- The API talks in whole cents: $15 is `1500`.
- Levels only change when the balance calls for it. Anything else is refused with a 422.
- Dropping a level and the proof check on level 4 are covered by unit tests, not driven here.
