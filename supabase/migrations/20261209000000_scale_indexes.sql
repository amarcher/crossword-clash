-- Scaling indexes for hot queries and nightly retention sweeps.
--
-- Several tables added after the initial schema rely on primary keys or
-- user-leading indexes that do not match either their hottest read paths
-- (`race_candidates`, unseen `race_replies`) or their nightly retention
-- sweeps (`retention_sweep`, `solve_traces_sweep`, `replay_shares_sweep`).
-- All indexes use IF NOT EXISTS so re-runs are idempotent.

-- `race_candidates(p_puzzle_key)` filters by puzzle_key and orders by seconds;
-- the table PK is (user_id, puzzle_key), which forced a sequential scan across
-- rows carrying up to 64 KB of JSONB `events`.
CREATE INDEX IF NOT EXISTS solve_traces_puzzle_seconds_idx
  ON solve_traces (puzzle_key, seconds);

-- Nightly `solve_traces_sweep()` deletes rows older than 1 year by created_at.
CREATE INDEX IF NOT EXISTS solve_traces_created_idx
  ON solve_traces (created_at);

-- Nightly `replay_shares_sweep()` deletes rows older than 1 year by created_at.
CREATE INDEX IF NOT EXISTS replay_shares_created_idx
  ON replay_shares (created_at);

-- Nightly `retention_sweep()` deletes old rows by created_at (the existing
-- index leads with client_ip, endpoint).
CREATE INDEX IF NOT EXISTS narrator_usage_created_idx
  ON narrator_usage (created_at);

-- Nightly `retention_sweep()` checks puzzles older than orphan_puzzle_grace.
CREATE INDEX IF NOT EXISTS puzzles_created_idx
  ON puzzles (created_at);

-- Nightly `retention_sweep()` checks NOT EXISTS by user_id on daily_results
-- and narrator_sessions for every idle anonymous user candidate.
CREATE INDEX IF NOT EXISTS daily_results_user_idx
  ON daily_results (user_id);

CREATE INDEX IF NOT EXISTS narrator_sessions_user_idx
  ON narrator_sessions (user_id);

-- Menu inbox reads unseen race replies for a recipient.
CREATE INDEX IF NOT EXISTS race_replies_to_unseen_idx
  ON race_replies (to_user_id, created_at DESC)
  WHERE seen_at IS NULL;
