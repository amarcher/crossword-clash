# Who is on a leaderboard

Since PR #355 (2026-11-19), only accounts post to the daily boards and the Daily Plus board. A guest never does.

Being on a board means your solve can be watched and raced, so posting follows the account's **Who can race and replay your solves** setting (`profiles.race_visibility`, the card on `/account`):

| Setting | Your row is shown to | You post |
| --- | --- | --- |
| Everyone (the default) | everyone | yes |
| Friends | your friends | yes |
| No one | only you | no |

## Where it is enforced

The server enforces the rule, so an older app build or a hand-made request can't get around it. Migration `20261202000000_board_visibility.sql` adds two functions and the policies that use them:

- **`board_can_post()`:** refuses an anonymous session and an account set to No one. The insert and update policies on `daily_results` use it.
- **`board_row_visible()`:** shows a row to everyone, to the owner's friends, or to the owner alone. A row with no profile was posted under a typed name before an account was required, and it stays visible to all.

It was confirmed applied in production on 2026-12-05: both functions answer through the public API, and `board_can_post()` is false for an anonymous caller.

## On the client

- **Guest:** `prepareDailyResult` parks the finish (`posted: false`). `saveParkedFinish` keeps it across a reload for the rest of the day. The finish screen and the board offer the account step (`useBoardJoin`, kind `account`, drawn by `BoardJoinPrompt`). Once the guest has an account and a username, the parked time posts by itself.
- **Account set to No one:** the finish is held (`postingHold: "disabled"`). The same prompt offers the who-may-watch choice instead, and the time posts once one is chosen.
- **Settings unreadable** (offline, a failed read): the finish is held as `unavailable` and nothing is posted.
- **The name form:** `BoardSignForm` is only shown to an account, to name a finish still under the default name or to rename a row an older client posted under it. A guest never sees it.
- **Only production posts:** a Vercel preview or local dev never writes to the boards (`boardPostsHere()`).

## What changed from before

The per-account "Leaderboard eligible" switch, which was stored in Auth user metadata as `solo_leaderboard_enabled`, is gone. So is guest posting under a typed name. Of the `leaderboardSettings.*` strings, only `checking` and `unavailable` are still shown (`dailyPostingNotice` builds the key from the hold, and returns nothing for `disabled`). The others (`title`, `label`, `hint`, `existing`, `loading`, `saving`, `error`, `retry`, `disabled`) belonged to the removed switch and are unused.
