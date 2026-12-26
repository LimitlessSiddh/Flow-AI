# Research

Every betting claim that was tested: the verdict, the proof, and the discussion.

## How to get to it (user POV)

- Press `Research` in the top bar, or the tab bar on a phone. A claim opens as its own page.

## Driving it with verify.mjs

Preconditions: the baseline in [README.md](./README.md). The demo seeds four made-up claims, all starting with "Demo:".

- **All of it.** `node $V run research`. Four `ok research:` lines.
- **Running test.** The bets graded, record and bets waiting match `/api/research`. Proof: `research-post.png`.
- **Notes and claims.** Both are read back from the API, then removed with `Undo`. Proof: `research-claim.png`.

## Gotchas

- `Undo` only removes what was typed on the page. A claim loaded from a research file can't be removed there.
- Real studies are not in the repository. They load from files in `data/research`.
