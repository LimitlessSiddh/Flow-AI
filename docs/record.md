# My Record: how Flow keeps and uses results

The point of My Record is to test whether Flow works, with data instead of a feeling. A handful of bets can't
answer that; hundreds of graded plays can. So Flow saves **every** play it shows, not only the ones you bet,
grades them from official box scores, and turns them into a few honest checks.

## What gets stored

Two tables in the same SQLite file as the board (`data/flow.db`). Both are append-and-grade: rows are written
before a game, frozen when it starts, and only gain a result afterwards.

| Table          | One row per                | Written when                                    | Holds                                                                                                                                                    |
| -------------- | -------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `play_history` | play Flow put on the board | every scan, and when you change a price         | market, line, Flow Signal, Flow's form rate (`model`), Flow's chance at the price (`estimate`), the price and book, model version, closing price, result |
| `picks`        | bet you placed             | "I bet this", Log a bet, or `pnpm picks import` | the same snapshot of Flow's numbers, **your** price, closing price, result, and whether Flow or you graded it                                            |

Why separate from `plays`: the board table is a working copy. Each scan rewrites it and deletes plays that
dropped off, which is right for the board but would quietly erase history. `play_history` never loses a row; a
play a later pre-game scan dropped is kept and marked `on_board = false`, and the record leaves it out.

Why snapshots freeze at the start: so nothing (a rescan, a price you type later) can rewrite what Flow said
before the game. That keeps the test honest.

`model_version` (for example `signal-v2+form0.35`) is stamped on every row, so when the model changes we can
compare old and new versions instead of mixing them.

## How it fills in

```
 scan ──► plays (board) ──► play_history (snapshot, until the game starts)
 "I bet this" / Log a bet ──► picks
 every 10 min (Mac scheduler, and the app) ──► closing prices for games starting within 40 min
 2, 5, 8 AM + at login (Mac scheduler), and hourly in the app ──► grade every open play from the last 7 days
```

## A bet's price

A price often reaches Flow after you save the bet: a Betway check, a price you type on the play, the closing price
fetched before the start. So a bet saved without a price stays open for one (`record/pickPrices.ts`).

- **Same bet only.** Same player, stat, side, line and day. A price at another line is never used.
- **Order.** Betway, then your other books, then the closing price. The book is saved with the price.
- **Before the start only.** A price a book posted after the game began is ignored.
- **When.** At save, after a book check, after a scan, when you type a price, and every 10 minutes.
  `pnpm picks prices` runs it by hand.
- **Yours stays yours.** `price_from` says where a price came from. One you typed is never replaced, and one you
  cleared stays blank. The line and the result never change.

Threes, rebounds, assists and NHL points cost too many Odds API credits to buy for a whole slate. ESPN shows
DraftKings' prices for them free (`espnProps.ts`, NBA and NHL; its NFL feed has no prices). Each scan saves them as a
look at DraftKings, so Flow's lines, Signal and ranking don't move, and a bet saved at the same line gets the price.
The 10-minute job looks again for bets still without one.

The calendar and the header count bets the way My Record does (a parlay is one bet), from the same code.

## Nightly grading with Flow closed

`pnpm schedule install` sets up two macOS launchd jobs (`~/Library/LaunchAgents/com.flow.*.plist`). launchd
is built into macOS: free, no server, nothing extra running.

| Job     | When                                    | What it does                                                         |
| ------- | --------------------------------------- | -------------------------------------------------------------------- |
| `grade` | 2, 5 and 8 AM, and at login             | `pnpm grade`: every date in the last 7 days that still has open rows |
| `close` | every 10 minutes while the Mac is awake | `pnpm close`: stops at once unless a game starts within 40 minutes   |

- **Asleep or off.** launchd runs a missed 2 AM job as soon as the Mac wakes, and the login run catches up after
  the Mac was off. Because every run looks back a week, nothing is lost by skipping a night.
- **Three runs a night.** 2 AM grades almost everything; 5 and 8 AM pick up late west-coast games and late stat
  feeds. Each run only fills in rows with no result, so extra runs are free and never touch a result you set.
- **Postponed games.** Rows wait while the game isn't final. After 8 hours past the start they count as "needs a
  look" (same rule as the record page), and they keep being retried for 7 days.
- **One at a time.** Every run writes a row to `job_runs`; a `running` row is a lock, so the app's hourly grading
  and the scheduler never grade at once. A run that died (Mac slept mid-run) stops locking after 30 minutes.
  The SQLite file waits up to 10 seconds for a lock instead of failing when the app is writing.
- **Logs.** `data/logs/grade.log` and `close.log`, trimmed to stay under 1 MB. `pnpm health` shows whether the jobs
  are installed and how the last run went. A Notification Center banner says what got graded.
- **Odds API credits.** The close job pays only for your own prop picks, at most once per game (the attempt is
  saved before the call), and never from credits held for later mornings (see Odds credits in `scoring.md`). In a fresh process it uses the last credit count
  the database saw. Game-line closes come from ESPN, free.
- **Missed closing prices.** If the Mac slept through a start, the next grading run reads DraftKings' closing game
  line from ESPN's page for the finished game, free. Those rows say `close_source = recovered`. They only fill
  blanks, and a recovered price never becomes the price of a bet you saved without one. Props aren't covered. For
  games older than 7 days, run `pnpm close --recover YYYY-MM-DD` once.
- **Node upgrades.** The jobs point at the Node binary that ran `pnpm schedule install`. If Node moves,
  `pnpm health` says so; run `pnpm schedule install` again.

## Report card

After each scheduled grading, the Mac checks whether 70% of last night's plays have a result. Once they do, it
builds one report card for the day (`record/reportCard.ts`), saves it in `job_runs` and shows a banner.
`pnpm report-card` prints it any time.

- **Results:** yesterday, the last 7 days, the 7 before that, and every model version.
- **Old against new:** the error of the season-long prop chance and of the formula it replaced, on the same plays.
- **Shopping for price:** `play_history` keeps the best price on the same line (`best_odds`, `best_book`), the other
  books' average (`others_implied`) and how many books had it. The card shows what the best price would have returned.
- **Alarms,** on the live version's last 7 days with 200 or more plays: the new prop chance is clearly worse than the
  old one, plays win 5 points more or less often than Flow said and luck doesn't explain it, or over 10% of props are
  void.

An alarm only tells you. Nothing changes the model by itself.

- **Grading** (`packages/engine/src/settle.ts`) uses final scores for team markets and the player's game log for
  props. A player who didn't play is graded `void`, like the books do. If the stats source has no answer, the row
  stays ungraded and the record page flags it after 8 hours so you can check it by hand. A result you set
  yourself is never overwritten.
- **Closing prices** (`record/close.ts`): game lines come free from ESPN. Prop prices cost Odds API credits, so
  Flow only fetches them for your prop picks, once per game, in the last 20 minutes, and never from credits
  held for later mornings. The close only counts against your price when it's for the same line.
- **The math** (`packages/core/src/record.ts`) is pure and tested: grading, profit at a flat $10, ROI, closing
  line value, calibration buckets and the form-weight fit.

## How the data improves Flow

| Check                               | Question it answers                                         | What we do with it                                                                                           |
| ----------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Calibration                         | Do Flow's 60% plays hit about 60%?                          | If Flow is over-confident, lean more on the price                                                            |
| Form weight fit                     | How far should Flow move from the price toward recent form? | Today 35%. After 150 priced results the page shows the best fit; we change `FORM_WEIGHT` only after a review |
| Splits (type, sport, signal, value) | Which kinds of plays actually win?                          | Raise or lower the bar for weak groups, or hide them                                                         |
| Closing line value                  | Was your price better than the price at the start?          | The fastest honest signal: it settles in weeks, wins take months                                             |

Every number stays computed in code. AI never grades a result or changes a stat.

## Research claims

The Research page reads three tables: `research` (one row per claim), `research_updates` (the discussion) and
`research_bets` (paper bets that count toward a running test).

- **Studies come from a file.** Run `pnpm research <file.json>`, or drop it in `data/research` and the 10-minute
  background job loads it. The shape is `ResearchFile` in `packages/engine/src/claims.ts`. An unknown key or a bad
  number refuses the whole file, so a typo never drops a result silently.
- **Loading a file again is safe.** It replaces the study and its own updates. Notes typed on the page stay, and a
  bet keeps the price it was first saved with.
- **A running test counts itself.** Bets join `play_history`, so nightly grading moves the count. `paperProgress` in
  `packages/core` works out the record and the return. Changing the verdict takes a new file.
- **Your studies stay on your computer.** `data/` is ignored by git, and this repository is public.

## Why this stack (and what we skipped)

- **SQLite, same file.** One user, one laptop, a few hundred rows a day: about 100k rows a year, which SQLite
  reads in milliseconds. No server to run, free, and Drizzle keeps the move to Postgres a config change when
  Flow has more users.
- **launchd plus timers inside the API process, no Redis or queue.** The jobs are two small loops (closing
  prices, grading) for one person. A queue (Redis, BullMQ) earns its keep with many workers or many users; here it would be one
  more thing to install and keep running for no gain. The same functions run from the terminal
  (`pnpm grade`, `pnpm close`); launchd calls them when the app is closed, and a hosted scheduler can call
  them later without changes.
- **Box scores, not web searches, for grading.** Official stats are free, exact and instant; searching a few
  hundred plays a night would be slower, cost usage, and could misread a page.
- **CSV export.** `Spreadsheet` on the record page (or `/api/record.csv`) downloads every row, for your own
  analysis in Sheets or anywhere else.

When Flow goes multi-user: move to Postgres, run grading and closing prices as scheduled jobs on the server
(that's when a queue makes sense), and add a user id to `picks`. The tables are shaped for that already.
