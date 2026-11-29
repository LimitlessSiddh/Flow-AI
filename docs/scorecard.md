# Scorecard: is Flow's model right?

My Record is about your bets. The Scorecard grades Flow's model: are its chances honest, does it beat the
closing price, and which kinds of plays can be trusted. It reads the same `play_history` and `picks` rows that
My Record and the nightly grader fill in. Nothing new is collected.

All the math is in `packages/core/src/scorecard.ts` (pure and tested). The engine groups stored rows
(`packages/engine/src/record/scorecard.ts`) and the API serves them at `GET /api/scorecard`
(`view=all|picks`, `from`, `to`, `league`, `version`).

## Honest with small samples

- **Ranges, not just numbers.** ROI comes with a 90% range from the spread of the actual profits. Hit rates
  use a Wilson range. If a range crosses zero, the page says we can't tell yet.
- **Trust ladder** for the whole view: Too early (under 100 decided), Early (100+), Building (400+), Solid (1,000+).
- **Locked sections.** Calibration, beat-the-close and ROI stay hidden until they have 100 plays behind them.
- **One model version at a time.** Every row is stamped with `model_version`. The page shows one version
  (the current one by default) so a model change never mixes old and new results.
- **Estimated lines** have no price, so they never count toward ROI. A group made mostly of them says
  "Needs prices". Their hits still count toward calibration.

## Verdicts (fixed rules)

| Verdict      | Rule                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------- |
| Too few      | under 100 priced, decided plays                                                             |
| Needs prices | 100+ decided, but under a quarter of them priced                                            |
| Working      | the whole ROI range is above 0, and the price beat the close at least 52% (when 30+ closes) |
| Not working  | the whole ROI range is below 0, or ROI is negative and the price beat the close under 47%   |
| Watch        | everything else                                                                             |

Groups: sport, bet type, prop stat (per league), Flow Signal tier, bet value.

## What to change

The page lists changes worked out by rule, never by AI. Nothing changes on its own.

- **Calibration:** a chance bucket with 50+ plays whose whole hit-rate range sits below Flow's chance (too
  sure) or above it (too careful).
- **Form weight:** once `fitFormWeight` has 150 priced results and its best weight differs from today's.
- **Hide a group:** any "Not working" prop stat, tier or value group. Ready at 150 priced plays; under that
  it is marked as a trial. Sport and bet-type totals are never offered.
