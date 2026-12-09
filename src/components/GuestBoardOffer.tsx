import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Flame } from "lucide-react";
import { useMaybeAccount } from "../contexts/AccountContext";
import { availableProviders, fetchEnabledProviders, type AuthProvider } from "../lib/account";
import { guestOfferKind } from "../lib/guestOffer";
import { track } from "../lib/analytics";
import { ProviderButton } from "./Account/ProviderButton";

interface GuestBoardOfferProps {
  /** Where the parked time would stand today; null while unknown (the card then names no rank). */
  rank: number | null;
  /** The player's daily streak: on a milestone day the card leads with it. */
  streak?: number;
  /** Where the card sits, for the funnel: `finish` or `board`. */
  placement: "finish" | "board";
  /** Where the web's provider should send the player back to (the play screens pass "/"). */
  returnTo?: string;
  darkMode?: boolean;
  className?: string;
}

/**
 * The way onto the board for a player without an account (guestOffer.ts): the
 * rank their time would hold, or on a streak's milestone day the streak that
 * lives on this device only, over the sign-in buttons themselves. No sheet in
 * between and nothing to dismiss: it is an offer that sits under Share.
 */
export function GuestBoardOffer({ rank, streak, placement, returnTo, darkMode, className = "" }: GuestBoardOfferProps) {
  const { t } = useTranslation();
  const account = useMaybeAccount();
  const [enabled, setEnabled] = useState<Record<AuthProvider, boolean> | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const kind = guestOfferKind(streak);
  const where = `${placement}-${kind}`;

  useEffect(() => {
    let alive = true;
    void fetchEnabledProviders().then((answer) => {
      if (alive) setEnabled(answer);
    });
    return () => {
      alive = false;
    };
  }, []);

  const offered = !!account?.available && availableProviders().length > 0;
  useEffect(() => {
    if (offered) track("guest_offer_shown", { placement, kind });
  }, [offered, placement, kind]);

  if (!account || !offered) return null;
  const providers = availableProviders();

  const signIn = (provider: AuthProvider) => {
    setBusy(true);
    setFailed(false);
    account.signIn(provider, { placement: where, returnTo }).then(
      // On the web the page is leaving for the provider: the buttons stay busy meanwhile.
      (outcome) => {
        if (outcome !== "redirecting") setBusy(false);
      },
      (err: unknown) => {
        console.warn("Sign-in failed:", err);
        setBusy(false);
        setFailed(true);
      },
    );
  };

  const title = kind === "streak" ? t("guestOffer.streakTitle", { count: streak }) : rank ? t("guestOffer.rankTitle", { rank }) : t("guestOffer.timeTitle");
  return (
    <section
      data-testid="guest-offer"
      data-kind={kind}
      aria-labelledby="guest-offer-title"
      className={`grid gap-2.5 rounded-2xl p-3 text-center ${darkMode ? "bg-white/5 ring-1 ring-stage-line" : "bg-brand-50 ring-1 ring-brand-100"} ${className}`}
    >
      <h3 id="guest-offer-title" className={`flex items-center justify-center gap-1.5 text-balance font-display text-base font-bold ${darkMode ? "text-white" : "text-ink"}`}>
        {kind === "streak" && <Flame className="size-5 shrink-0 text-gold-500" aria-hidden="true" />}
        {title}
      </h3>
      {kind === "streak" && (
        <p className={`text-sm ${darkMode ? "text-white/70" : "text-ink-soft"}`}>{rank ? t("guestOffer.streakBodyRank", { rank }) : t("guestOffer.streakBody")}</p>
      )}
      {providers.map((provider) => (
        <ProviderButton key={provider} provider={provider} size="lg" scheme={darkMode ? "dark" : "light"} disabled={!enabled?.[provider]} busy={busy} onClick={() => signIn(provider)} className="w-full" />
      ))}
      {failed && <p role="alert" className="text-sm text-red-700">{t("guestOffer.failed")}</p>}
    </section>
  );
}
