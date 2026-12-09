/**
 * A Plus subscriber's studio drafting allowance, read from their own
 * `feature_usage` row for the current UTC month (RLS: select-own). The server
 * meters through consume_allowance; this only shows what is left.
 */
import { supabase } from "./supabaseClient";

/** Mirrors STUDIO_CLAUDE_CALLS_PER_MONTH in supabase/functions/_shared/plusAccess.ts. */
export const STUDIO_CLAUDE_CALLS_PER_MONTH = 100;

export interface StudioAllowance {
  used: number;
  /** The plan's allowance plus any bonus credits. */
  limit: number;
  /** "YYYY-MM-01" */
  month: string;
}

/** The first day of the UTC month `now` falls in, as the `feature_usage.month` key. */
export function usageMonth(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export function allowanceLeft(a: StudioAllowance): number {
  return Math.max(0, a.limit - a.used);
}

export async function fetchStudioAllowance(userId: string, now: Date = new Date()): Promise<StudioAllowance> {
  const none = { used: 0, limit: STUDIO_CLAUDE_CALLS_PER_MONTH, month: usageMonth(now) };
  if (!supabase) return none;
  const { data, error } = await supabase
    .from("feature_usage")
    .select("used, bonus, month")
    .eq("user_id", userId)
    .eq("feature", "studio_claude")
    .eq("month", none.month)
    .maybeSingle();
  if (error || !data) return none;
  return { used: data.used, limit: STUDIO_CLAUDE_CALLS_PER_MONTH + data.bonus, month: none.month };
}

/** Mirrors NARRATOR_MINUTES_PER_MONTH in supabase/functions/_shared/plusAccess.ts. */
export const NARRATOR_MINUTES_PER_MONTH = 180;

/** The share of a monthly cap after which the app starts to mention it. */
export const NEAR_LIMIT = 0.8;

/**
 * The caps are generous and not advertised (Andrew, 2026-12-08): the terms
 * state them, and the app shows usage only once it is close to one.
 */
export function nearLimit(a: { used: number; limit: number }): boolean {
  return a.limit > 0 && a.used >= a.limit * NEAR_LIMIT;
}

export interface PlusUsage {
  drafts: StudioAllowance;
  hostMinutes: StudioAllowance;
}

/** Both metered Plus features for the current UTC month, from the user's own `feature_usage` rows. */
export async function fetchPlusUsage(userId: string, now: Date = new Date()): Promise<PlusUsage> {
  const month = usageMonth(now);
  const usage: PlusUsage = {
    drafts: { used: 0, limit: STUDIO_CLAUDE_CALLS_PER_MONTH, month },
    hostMinutes: { used: 0, limit: NARRATOR_MINUTES_PER_MONTH, month },
  };
  if (!supabase) return usage;
  const { data, error } = await supabase
    .from("feature_usage")
    .select("feature, used, bonus")
    .eq("user_id", userId)
    .eq("month", month)
    .in("feature", ["studio_claude", "narrator_minutes"]);
  if (error || !data) return usage;
  for (const row of data) {
    const target = row.feature === "studio_claude" ? usage.drafts : row.feature === "narrator_minutes" ? usage.hostMinutes : null;
    if (!target) continue;
    target.used = row.used;
    target.limit += row.bonus;
  }
  return usage;
}
