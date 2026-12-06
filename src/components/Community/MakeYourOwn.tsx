import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Sparkles } from "lucide-react";
import { useMaybeAccount } from "../../contexts/AccountContext";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useFreeMonth } from "../../hooks/useFreeMonth";
import { plusEnabled } from "../../lib/plus";
import { track } from "../../lib/analytics";
import { useTransitionNavigate } from "../../hooks/useTransitionNavigate";
import { buttonClass } from "../ui/buttonStyles";

const StudioDemo = lazy(() => import("./StudioDemo"));

const LG_QUERY = "(min-width: 64rem)";
const STEPS = ["makeStep1", "makeStep2", "makeStep3", "makeStep4", "makeStep5"] as const;

// The corner squares carry the frame's curve themselves (the frame's 6px radius, less its 1px
// padding), as MiniGridThumb's do: clipping the squares with overflow-hidden on a rounded frame
// cut their corners. Written out in full so Tailwind finds them.
const CORNER: Record<number, string> = { 0: "rounded-tl-[5px]", 3: "rounded-tr-[5px]", 12: "rounded-bl-[5px]", 15: "rounded-br-[5px]" };

/** A 4×4 grid with its top row filled: the slim row's picture of a puzzle being made. */
function GridMark() {
  return (
    <span aria-hidden="true" className="grid size-10 shrink-0 grid-cols-4 gap-px rounded-md bg-ink p-px">
      {Array.from({ length: 16 }, (_, i) => (
        <span key={i} className={`${i < 4 ? "bg-brand-200" : "bg-surface"} ${CORNER[i] ?? ""}`} />
      ))}
    </span>
  );
}

/**
 * "Make your own crossword" on the community page (Andrew, 2026-12-05): on a wide screen a
 * card with the studio building a birthday puzzle (StudioDemo) beside the steps, which light
 * up as each one plays; below `lg` one slim row, so the puzzles stay near the top of a phone.
 *
 * Shown to everyone, signed out included (the Plus nudge it replaces showed nothing to a
 * visitor without an account). The action follows the account: a subscriber, or a build
 * without Plus or accounts, goes to the studio; anyone else gets the Plus sheet, which asks a
 * visitor to sign in first.
 */
export function MakeYourOwn({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  const navigate = useTransitionNavigate();
  const account = useMaybeAccount();
  const wide = useMediaQuery(LG_QUERY);
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const freeMonth = useFreeMonth().annual;
  const [step, setStep] = useState<number | null>(null);

  const pitch = plusEnabled() && !!account?.available && !account.plus;
  const note = pitch ? t(freeMonth ? "community.makeNoteFree" : "community.makeNote") : null;
  const go = () => {
    track("make_your_own", { placement: wide ? "community-card" : "community-row", plus: !pitch });
    if (pitch && account) account.openPaywall({ placement: "community", feature: "studio", returnTo: "/puzzles" });
    else navigate("/studio");
  };

  if (!wide) {
    return (
      <button
        type="button"
        onClick={go}
        data-testid="make-your-own"
        className={`lift flex min-h-16 w-full items-center gap-3 rounded-2xl bg-surface px-3.5 py-2.5 text-left ring-1 ring-line shadow-card focus-visible:outline-2 focus-visible:outline-brand-500 ${className}`}
      >
        <GridMark />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold leading-snug text-ink">{t("community.makeTitle")}</span>
          {/* One line at 375 px: the Plus note when there is one (both together were cut off), else how it works. */}
          <span className="block truncate text-sm text-muted">{note ?? t("community.makeRowSubtitle")}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-subtle" aria-hidden="true" />
      </button>
    );
  }

  return (
    <section
      aria-labelledby="make-your-own-title"
      data-testid="make-your-own"
      className={`grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-center gap-8 rounded-3xl bg-surface p-5 text-left ring-1 ring-line shadow-card ${className}`}
    >
      {/* 1200×700, the animation's own frame: the box is reserved before it loads */}
      <div className="aspect-[12/7] overflow-hidden rounded-2xl bg-canvas">
        <Suspense fallback={null}>
          <StudioDemo label={t("community.makeDemoLabel")} onStep={setStep} reduceMotion={reduceMotion} />
        </Suspense>
      </div>
      <div className="flex flex-col gap-4 pr-2">
        <div>
          <h2 id="make-your-own-title" className="font-display text-2xl font-bold tracking-tight text-ink">
            {t("community.makeTitle")}
          </h2>
          <p className="mt-1 text-sm leading-snug text-muted text-balance">{t("community.makeBody")}</p>
        </div>
        <ol className="grid gap-1.5">
          {STEPS.map((key, i) => {
            const on = step === i;
            return (
              <li key={key} aria-current={on ? "step" : undefined} className={`flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors duration-200 ${on ? "bg-brand-50 text-ink" : "text-ink-soft"}`}>
                <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums transition-colors duration-200 ${on ? "bg-brand-600 text-white" : "bg-surface-sunken text-muted"}`}>{i + 1}</span>
                <span className={`text-sm leading-snug ${on ? "font-semibold" : ""}`}>{t(`community.${key}`)}</span>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <button type="button" onClick={go} className={buttonClass("primary", "md")}>
            <Sparkles className="size-4" aria-hidden="true" />
            {t("community.makeCta")}
          </button>
          {note && <span className="text-xs text-muted">{note}</span>}
        </div>
      </div>
    </section>
  );
}
