# Climb to $1M

A 13-level plan for turning $10 into $1M with one parlay a day. It lives on the Research page. Flow never places a bet:
you add each parlay and say how it went, and the page works out the rest.

## How it's built

| Part                            | Does                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| `packages/core/src/climb.ts`    | The levels and `climbFrom(log)`, which works out every number. Pure and tested           |
| `climb_log` table               | One row per event: `bet`, `cash` (level up), `drop` (level down), `adjust` (balance fix) |
| `packages/engine/src/climb.ts`  | Checks a change against the rules, then writes it                                        |
| `/api/climb`                    | Reads the climb. Every change answers with the climb worked out again                    |
| `apps/web/src/components/climb` | The page, on desktop and phone                                                           |

- **Only events are saved.** Balance, level and hits are never stored, so they can't disagree with the bets.
- **Money is whole cents** from the database to the page. Only the page turns it into dollars.
- **A balance fix saves the difference**, not the new balance. A bet that settles later still counts.
- **Level changes are undone newest first**, so the levels always connect.
- The log is separate from My record. Legs saved there as single bets are not counted twice.

## The rules

- **Level up:** reach the level's target, take the cash-out, then use the next bet size.
- **Level down:** at half of what the level started with, go back one level.
- **Level 1:** under $10 the climb stops. No topping up.
- **Level 4** only ends after 100 settled parlays with at least 27% hitting. The bets grow fast after that.

To change the plan, edit `CLIMB_LEVELS`. The tests check that it still adds up to $1M.

## Where the odds come from

"Three ways up" was worked out on Dec 28, 2026 for a $10 start and parlays that pay 4.5 times the bet. Every balance the
rules can lead to was solved exactly, not simulated. The level 4 check was left out.

- **13 levels:** about 1 in 9.5 million with no edge (22.2% hitting). About 1 in 21 at 27%, taking about 2,050 parlays.
- **Perfect run:** 106 hits in a row.
- **All in:** 8 hits in a row, 4.5^8 = 1 in 168,000.
