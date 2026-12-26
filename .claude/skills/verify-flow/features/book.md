# Your sportsbook

Journey: `run book`. The Board's book column, its picker and the "On Betway" tile.

- The demo seeds one Betway check: Jordan Hale at Flow's line, Cole Ridley at another line, Mika Laine not listed.
  Team bets weren't checked, so they must say "Not checked", never "Not listed".
- FanDuel and BetMGM come from Flow's own price pulls.
- Logging a bet must save the price of the picked book. Check it through the API, not the message.
