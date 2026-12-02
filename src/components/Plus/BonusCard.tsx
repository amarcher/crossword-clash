import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CircleCheck, Loader2, Lock, Trophy } from "lucide-react";
import { Button, Card, Eyebrow, MiniGridThumb, TransitionLink } from "../ui";
import { PlusBadge } from "../ui/PlusBadge";
import { useMaybeAccount } from "../../contexts/AccountContext";
import { useGame } from "../../contexts/GameContext";
import { useBestTimes } from "../../hooks/useSolveHistory";
import { useTransitionNavigate } from "../../hooks/useTransitionNavigate";
import { bonusArtUrl, clueCount, fetchBonusCard, loadBonusPuzzle, shapePuzzle, type BonusCard as Card_ } from "../../lib/bonus";
import { leaderboardPath } from "../../lib/dailyLeaderboard";
import { plusEnabled } from "../../lib/plus";
import { formatDuration } from "../../lib/soloStats";
import { track } from "../../lib/analytics";
import { dayKey } from "../../lib/soloStats";
import { prefetchOnIntent } from "../../routeModules";

/**
 * The "Daily Plus" on the menu (called the bonus in code, data and analytics; bonus.ts; Plus only, no free play): the card,
 * its title, theme and grid shape, for everyone; Play loads it for Plus and
 * opens the pitch for anyone else (`paywall_viewed { placement: "bonus" }`).
 * Nothing renders while Plus is switched off or when today has no bonus.
 *
 * Nothing moves once it is drawn (Andrew, 2026-12-02): while the card is on
 * its way a placeholder of the card's size holds its place, and the drawing's
 * box and the grid stamp under the title are there from the first frame, the
 * drawing fading in when it loads. Only a day without a drawing changes the
 * card, back to the plain thumbnail.
 */
/**
 * The last card and drawing answer this session, by day: coming back to the
 * menu (the puzzle's Go back) drew the placeholder again for a moment while
 * the card refetched (Andrew, 2026-12-02). A remembered day draws at once.
 */
let remembered: { day: string; card: Card_ | undefined; art: "shown" | "none" | null } | null = null;

/** Tests: forget the remembered card. */
export function forgetBonusCard(): void {
  remembered = null;
}

export function BonusCard() {
  const { t } = useTranslation();
  const account = useMaybeAccount();
  const game = useGame();
  const navigate = useTransitionNavigate();
  const bestTimes = useBestTimes();
  // null while on its way, undefined on a day without one.
  const today = dayKey(new Date());
  const known = remembered?.day === today ? remembered : null;
  const [card, setCard] = useState<Card_ | null | undefined>(known ? known.card : null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // The day's drawing: its place is kept while it loads ("pending"), it fades
  // in ("shown"), and a day without one (a 404, or the SPA shell answering for
  // the path) gets the plain card ("none").
  const [art, setArt] = useState<"pending" | "shown" | "none">(known?.art ?? "pending");
  const on = plusEnabled() && !!account?.available;

  useEffect(() => {
    if (!on) return;
    let live = true;
    void fetchBonusCard().then((c) => {
      if (!live) return;
      setCard(c ?? undefined);
      remembered = { day: today, card: c ?? undefined, art: remembered?.day === today ? remembered.art : null };
      if (!c) return;
      track("bonus_viewed", {});
    });
    return () => {
      live = false;
    };
  }, [on]);

  if (!on || card === undefined) return null;
  if (!card) return <BonusCardPlaceholder />;
  const hasArt = art !== "none";
  const best = bestTimes[card.identity];
  const solved = typeof best === "number";
  const plus = !!account?.plus;

  const play = async () => {
    if (!plus) {
      account?.openPaywall({ placement: "bonus", feature: "bonus" });
      return;
    }
    setBusy(true);
    setFailed(false);
    const puzzle = await loadBonusPuzzle(card.day);
    if (!puzzle) {
      setBusy(false);
      setFailed(true);
      return;
    }
    track("bonus_started", {});
    if ((await game.handleSoloPuzzleLoaded(puzzle)) === false) {
      setBusy(false);
      return;
    }
    game.setSoloTheme(card.theme ?? null);
    navigate("/solo/play");
  };

  // The grid first in its box: the wide menu (index.css) sizes the box's first child and lays the padlock over it.
  const thumb = (box: string, badge: string, icon: string, frame?: boolean) => (
    <div data-card-thumb={frame ? "" : undefined} data-card-stamp={frame ? undefined : ""} className={`relative ${box}`}>
      <MiniGridThumb puzzle={shapePuzzle(card)} solved={solved} className={plus ? "" : "opacity-60"} />
      {!plus && (
        <span className="absolute inset-0 grid place-items-center" aria-hidden="true">
          <span className={`grid place-items-center rounded-full bg-surface/95 text-gold-700 shadow-card ring-1 ring-gold-100 ${badge}`}>
            <Lock className={icon} />
          </span>
        </span>
      )}
    </div>
  );

  return (
    // The data-card-* hooks are the dailies' (DailyHero's) card frame: on a wide window the menu
    // sizes this card like them (index.css). The thumbnail's box sizes its first child.
    <Card role="region" aria-label={t("bonus.eyebrow")} data-menu-card className={`overflow-hidden ${solved ? "bg-brand-50! border-brand-200!" : ""}`} data-solved={solved || undefined}>
      {/* As on the dailies: the label (Plus marked with the badge's seal), then the theme as a badge, no rule under it. */}
      <div data-card-head className="flex min-h-10 flex-wrap items-center gap-x-2.5 gap-y-1 px-5 pt-4 sm:min-h-11 sm:px-6 sm:pt-5">
        <Eyebrow className="inline-flex shrink-0 items-center gap-1">
          {t("bonus.eyebrow")}
          <PlusBadge interactive={false} size="1.15em" />
        </Eyebrow>
        {card.theme && (
          <span data-theme className="max-w-full min-w-0 truncate rounded-full bg-gold-50 px-2.5 py-0.5 text-xs leading-5 font-semibold text-gold-700 ring-1 ring-gold-100" title={card.theme}>
            {card.theme}
          </span>
        )}
      </div>
      <div data-card-body className="flex items-start gap-5 px-5 pt-2 pb-4 sm:px-6 sm:pt-2.5 sm:pb-6">
        <div data-card-text className="min-w-0 flex-1">
          <h2 data-card-title className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink sm:text-[32px]">{card.title}</h2>
          {solved ? (
            <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-brand-700 tabular-nums">
              <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
              {t("menu.dailySolvedIn", { time: formatDuration(best) })}
            </p>
          ) : (
            // The dailies' line (Andrew, 2026-11-24: the longer "an extra puzzle for Plus" wrapped beside
            // the drawing and made the card tall). The padlock and the button say it is Plus.
            <p className="mt-1 text-sm text-muted tabular-nums">{t("menu.dailyMeta", { width: card.width, height: card.height, count: clueCount(card) })}</p>
          )}
          {hasArt && thumb("mt-3 w-11 sm:w-12", "size-6", "size-3.5")}
        </div>
        {/* The grid's shape, a padlock over it for a viewer without Plus. With a drawing it is a
            small stamp under the title and the drawing takes this place: decoration (no alt),
            multiplied onto the card so its white is the card's own fill. */}
        {!hasArt && thumb("w-20 shrink-0 sm:w-28 lg:w-36", "size-10", "size-5", true)}
        <img
          src={bonusArtUrl(card.day)}
          alt=""
          aria-hidden="true"
          decoding="async"
          data-art
          data-card-art={hasArt ? "" : undefined}
          className={hasArt ? `${ART_BOX} object-contain mix-blend-multiply transition-opacity duration-150 ${art === "shown" ? "" : "opacity-0"}` : "hidden"}
          onLoad={() => {
            setArt("shown");
            if (remembered?.day === today) remembered.art = "shown";
          }}
          onError={() => {
            setArt("none");
            if (remembered?.day === today) remembered.art = "none";
          }}
        />
      </div>
      <div data-card-actions className="grid gap-2 px-5 pb-5 sm:px-6 sm:pb-6">
        <Button size="lg" variant={solved ? "secondary" : "primary"} block onClick={() => void play()} disabled={busy} aria-busy={busy || undefined} {...(plus ? prefetchOnIntent("/solo/play") : {})}>
          {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : !plus && <Lock className="size-4" aria-hidden="true" />}
          {plus ? t(solved ? "menu.dailyView" : "menu.dailyPlay") : t("bonus.playWithPlus")}
        </Button>
        {failed && (
          <p role="alert" className="text-sm text-red-700">
            {t("bonus.loadFailed")}
          </p>
        )}
      </div>
      {/* The bonus board is open to everyone, like the dailies': the times are public, the puzzle is not. */}
      {/* The whole strip opens the board, as on the dailies. */}
      <div data-card-foot className="relative flex items-center border-t border-line bg-surface-sunken/60 px-5 py-2.5 hover:bg-surface-sunken sm:px-6">
        <TransitionLink
          to={leaderboardPath("bonus")}
          onClick={() => track("mode_selected", { mode: "leaderboard", slot: "bonus" })}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-ink-soft after:absolute after:inset-0 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-500"
        >
          <Trophy className="size-4 text-gold-500" aria-hidden="true" />
          {t("menu.dailyLeaderboard")}
        </TransitionLink>
      </div>
    </Card>
  );
}

/** The drawing's box: the placeholder keeps the same one. */
const ART_BOX = "aspect-square w-28 shrink-0 sm:w-40 lg:w-44";

/**
 * The card's frame while today's card is on its way, laid out like a card
 * with a drawing (most days have one), so the menu under it never moves when
 * the card arrives.
 */
function BonusCardPlaceholder() {
  const { t } = useTranslation();
  return (
    <Card role="region" aria-label={t("bonus.eyebrow")} aria-busy="true" data-menu-card className="overflow-hidden">
      <div data-card-head className="flex min-h-10 flex-wrap items-center gap-x-2.5 gap-y-1 px-5 pt-4 sm:min-h-11 sm:px-6 sm:pt-5">
        <Eyebrow className="inline-flex shrink-0 items-center gap-1">
          {t("bonus.eyebrow")}
          <PlusBadge interactive={false} size="1.15em" />
        </Eyebrow>
      </div>
      <div data-card-body className="flex items-start gap-5 px-5 pt-2 pb-4 sm:px-6 sm:pt-2.5 sm:pb-6" aria-hidden="true">
        <div data-card-text className="min-w-0 flex-1 animate-pulse motion-reduce:animate-none">
          <div className="h-[35px] w-3/4 rounded-lg bg-surface-sunken sm:h-10" />
          <div className="mt-1 h-5 w-1/2 rounded bg-surface-sunken" />
          <div data-card-stamp className="mt-3 aspect-square w-11 rounded bg-surface-sunken sm:w-12" />
        </div>
        <div data-card-art className={`${ART_BOX} rounded-2xl bg-surface-sunken/60`} />
      </div>
      <div data-card-actions className="grid gap-2 px-5 pb-5 sm:px-6 sm:pb-6" aria-hidden="true">
        <div className="h-12 rounded-xl bg-surface-sunken" />
      </div>
      <div data-card-foot className="flex min-h-16 items-center border-t border-line bg-surface-sunken/60 px-5 sm:px-6" aria-hidden="true" />
    </Card>
  );
}
