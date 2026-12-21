# Model experiments

Every idea tested on Flow's model, including the ones that failed. Add a row before testing the next idea, so
the same one isn't tried twice. "Unseen" means the weights were fit only on earlier dates.

An idea goes live only when its whole 95% range is better on unseen games. Ranges come from resampling whole games,
because plays in one game win and lose together.

## Dec 21 2026 (plays from Nov 28 to Dec 20)

| Idea                                               | Tested on                                        | Result                                           | Decision                             |
| -------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------ | ------------------------------------ |
| Season-long prop chance (`prop1`)                  | 1,538 unpriced board plays, Dec 15 to 20, unseen | error 0.6647 to 0.6499, better by 0.008 to 0.021 | Live                                 |
| Keep off unpriced players who missed 3+ team games | 470 past plays                                   | 90% never counted because the player sat out     | Live                                 |
| Add last-5 and last-10 form to the prop chance     | 42,598 line checks, unseen                       | error 0.5637 to 0.5641                           | Rejected                             |
| Add opponent strength                              | same                                             | error 0.5637 to 0.5633                           | Too small, try again with more games |
| Add minutes, rest and home court on top            | same                                             | error 0.5633 to 0.5632                           | Too small, try again with more games |
| Use the new prop chance to beat book prices        | 1,106 priced props, unseen                       | adds nothing to the price (t = 0.2)              | Rejected                             |
| Order Best first by the new chance                 | 18 days, top 20 a day                            | hit 65.0% to 66.1%                               | Not proven, keep the current order   |
| Lean on the matchup model for team bets            | 652 priced team bets                             | best weight is 0 for moneyline and spread        | Rejected                             |

Numbers for the current model live in `pnpm review`, which also scores the new prop chance against the formula it
replaced on plays saved before their games started.
