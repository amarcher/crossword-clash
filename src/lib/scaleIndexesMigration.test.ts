import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const here = (rel: string) => decodeURIComponent(new URL(rel, import.meta.url).pathname);
const sql = readFileSync(here("../../supabase/migrations/20261209000000_scale_indexes.sql"), "utf8");

describe("scale indexes migration", () => {
  it("uses IF NOT EXISTS on every CREATE INDEX statement", () => {
    const creates = [...sql.matchAll(/CREATE INDEX\b[^\n;]+/gi)].map((m) => m[0]);
    expect(creates.length).toBeGreaterThanOrEqual(8);
    for (const stmt of creates) {
      expect(stmt).toMatch(/CREATE INDEX IF NOT EXISTS/i);
    }
  });

  it("covers hot race_candidates, unseen race_replies, and retention sweep columns", () => {
    expect(sql).toMatch(/ON solve_traces \(puzzle_key, seconds\)/);
    expect(sql).toMatch(/ON solve_traces \(created_at\)/);
    expect(sql).toMatch(/ON replay_shares \(created_at\)/);
    expect(sql).toMatch(/ON narrator_usage \(created_at\)/);
    expect(sql).toMatch(/ON puzzles \(created_at\)/);
    expect(sql).toMatch(/ON daily_results \(user_id\)/);
    expect(sql).toMatch(/ON narrator_sessions \(user_id\)/);
    expect(sql).toMatch(/ON race_replies \(to_user_id, created_at DESC\)\s+WHERE seen_at IS NULL/);
  });
});
