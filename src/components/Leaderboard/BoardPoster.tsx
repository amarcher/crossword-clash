import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PlusBadge } from "../ui";

interface BoardPosterProps {
  /** "h1" for the page's one board, "h2" for a board beside others. */
  heading: "h1" | "h2";
  /** Slot and day, e.g. "Daily Large · Wed, Dec 3". */
  eyebrow: string;
  /** The puzzle's name; null while it loads (a placeholder keeps the card's height). */
  title: string | null;
  /** The theme, shown as is (never "Today's theme: …"); empty when the puzzle has none. */
  theme?: string;
  tone?: "daily" | "plus";
  /** The poster's picture: the puzzle's grid, or the Daily Plus drawing. */
  art?: ReactNode;
  /** The day stepper, when this poster carries it (the page's one board). */
  stepper?: { onPrevious: () => void; onNext: () => void; previousDisabled: boolean; nextDisabled: boolean };
  /** The text column fades into the picture: for art that runs under it (the Daily Plus drawing), not a grid beside it. */
  fade?: boolean;
  /** A narrow card (a board beside others): a smaller grid and title. */
  compact?: boolean;
}

/**
 * A board's header (Andrew, 2026-12-03, "C"): one card with the puzzle's
 * name, its theme as a chip, the day's arrows and a picture of the puzzle
 * (its own grid; the Daily Plus's drawing), in place of the trophy, the
 * two-line title and the separate day row. Every day and slot looks
 * different with no new art to approve.
 */
export function BoardPoster({ heading: Heading, eyebrow, title, theme, tone = "daily", art, stepper, fade = true, compact = false }: BoardPosterProps) {
  const { t } = useTranslation();
  const plus = tone === "plus";
  return (
    <section
      data-testid="board-poster"
      // The grid's width; beside it the text takes exactly what is left (build 90: a fixed 58% ran the
      // title into the grid on the side-by-side boards of an iPad, a Mac or a desktop).
      style={{ "--poster-grid": compact ? "7rem" : "9rem" } as React.CSSProperties}
      className={`ov-open relative isolate min-h-48 overflow-hidden rounded-3xl bg-surface shadow-card ring-1 ${plus ? "ring-gold-100" : "ring-line"}`}
    >
      {art}
      <div className={`relative z-10 flex min-h-48 flex-col gap-1.5 p-4 ${fade ? "w-[58%] pr-6" : "w-[calc(100%-var(--poster-grid)-1.5rem)] pr-3"} ${fade ? "bg-gradient-to-r from-surface from-85% to-transparent" : ""}`}>
        <p aria-live="polite" className={`flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] ${plus ? "text-gold-700" : "text-brand-700"}`}>
          {plus && <PlusBadge interactive={false} size="1.1em" />}
          <span className="truncate">{eyebrow}</span>
        </p>
        {title ? (
          <Heading className={`line-clamp-3 font-display ${compact ? "text-xl" : "text-2xl"} font-extrabold leading-[1.08] tracking-tight text-ink text-balance`}>{title}</Heading>
        ) : (
          <span role="presentation" className="mt-1 h-7 w-4/5 rounded-lg bg-surface-sunken" />
        )}
        {theme && (
          <span className={`self-start rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${plus ? "bg-gold-50 text-gold-700" : "bg-brand-50 text-brand-700"}`}>{theme}</span>
        )}
        {stepper && (
          <span data-testid="board-day" className="mt-auto flex gap-1 pt-1">
            <button type="button" className={STEP} onClick={stepper.onPrevious} disabled={stepper.previousDisabled} aria-label={t("leaderboard.previousDay")}>
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button type="button" className={STEP} onClick={stepper.onNext} disabled={stepper.nextDisabled} aria-label={t("leaderboard.nextDay")}>
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </span>
        )}
      </div>
    </section>
  );
}

const STEP =
  "grid size-11 place-items-center rounded-xl bg-surface-sunken text-ink-soft hover:bg-line active:bg-line disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-brand-500";
