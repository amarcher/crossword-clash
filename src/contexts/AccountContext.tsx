import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useTransitionNavigate } from "../hooks/useTransitionNavigate";
import { useAccount, type Account } from "../hooks/useAccount";
import { accountsAvailable, resumeSignIn, signInWith, type AuthProvider, type SignInOutcome } from "../lib/account";
import { AccountSheet, type AccountSheetView } from "../components/Account/AccountSheet";
import { clearSolveHistory, ensureSolveHistory } from "../lib/solveHistory";
import { pullPrefs, startPrefsSync, stopPrefsSync } from "../lib/accountPrefs";
import { pullProgress, startProgressSync, stopProgressSync, uploadLocalProgress } from "../lib/soloProgressSync";
import { checkoutReturn, reconcileEntitlements, withoutCheckoutParam } from "../lib/plusPurchase";
import { nativePurchaseAvailable, syncNativePurchaseUser } from "../lib/nativePurchase";
import { plusEnabled, type PlusFeature } from "../lib/plus";
import { track } from "../lib/analytics";
import { Presence } from "../components/ui";

export interface OpenAccountOptions {
  /**
   * Where the provider should send the visitor back to. Screens that cannot
   * finish a sign-in themselves (the play screens) pass "/", so the menu picks
   * it up; the default is the current page.
   */
  returnTo?: string;
  /** Where the sheet was opened from, for the funnel. */
  placement?: string;
  /**
   * A specific sheet view (the username picker, the delete confirm). Without
   * one, an anonymous visitor gets the sign-in view and a signed-in solver
   * is taken to the account page (/account) instead of a sheet.
   */
  view?: Extract<AccountSheetView, "username" | "delete">;
}

export interface OpenPaywallOptions {
  /** Where the paywall was opened from, for the funnel (`paywall_viewed`). */
  placement: string;
  /** The gate that asked, if any. */
  feature?: PlusFeature;
  /** Where a sign-in started from the paywall should come back to. */
  returnTo?: string;
}

export interface AccountContextValue extends Account {
  sheetOpen: boolean;
  /** False in builds that cannot offer an account (no Supabase, or the native apps). */
  available: boolean;
  /** Opens the account sheet: sign-in when anonymous, the account page (or the named view) when signed in. */
  openAccount: (opts?: OpenAccountOptions) => void;
  /**
   * Opens the Plus pitch (docs/monetization-spec.md §3.3): sign-in first for an
   * anonymous visitor (Plus needs an account on the web), then the plans. A
   * no-op while the Plus launch switch is off.
   */
  openPaywall: (opts: OpenPaywallOptions) => void;
  /**
   * Starts a sign-in from a screen's own provider button, with no sheet in
   * between (the guest's rank card, Andrew 2026-12-09). The same path as the
   * sheet's buttons: the funnel event, then the provider; a first sign-in is
   * asked for its username afterwards. Rejects when the provider refuses.
   */
  signIn: (provider: AuthProvider, opts?: { placement?: string; returnTo?: string }) => Promise<SignInOutcome>;
}

const AccountContext = createContext<AccountContextValue | null>(null);

interface SheetState extends Omit<OpenAccountOptions, "view"> {
  view: AccountSheetView;
  error?: string | null;
  feature?: PlusFeature;
}

/**
 * Who is signed in (optional accounts for solvers), plus the one account sheet
 * every screen opens. Also finishes a sign-in that just came back from the
 * provider and, after the first one, asks the new account for a username.
 */
export function AccountProvider({ children }: { children: React.ReactNode }) {
  const account = useAccount();
  const navigate = useTransitionNavigate();
  const available = useMemo(() => accountsAvailable(), []);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [justReturned, setJustReturned] = useState(false);

  useEffect(() => {
    if (!available) return;
    let live = true;
    void resumeSignIn().then(({ returned, error }) => {
      if (!live) return;
      if (error) setSheet({ view: "account", error });
      else if (returned) setJustReturned(true);
    });
    return () => {
      live = false;
    };
  }, [available]);

  // Back from Stripe Checkout (web): the webhook may still be in flight, so ask
  // verify-purchase to reconcile, refresh, and show the Plus view; either way
  // drop the `checkout` parameter so a reload does not repeat this.
  const { refreshEntitlements, sessionUserId } = account;
  useEffect(() => {
    // With Plus off this build never started a checkout; a stray parameter
    // (a preview's purchase that landed on production) must not reconcile here.
    if (!available || !plusEnabled() || typeof window === "undefined") return;
    const outcome = checkoutReturn(window.location.search);
    if (!outcome) return;
    window.history.replaceState(window.history.state, "", withoutCheckoutParam(window.location.href));
    if (outcome !== "success") return;
    track("purchase_completed", { channel: "stripe" });
    void reconcileEntitlements("stripe")
      .catch(() => [])
      .then(() => refreshEntitlements())
      .finally(() => setSheet({ view: "plus", placement: "checkout-return" }));
  }, [available, refreshEntitlements]);

  // Apps: RevenueCat is keyed by the session user (anonymous included) and follows a sign-in.
  useEffect(() => {
    if (sessionUserId && nativePurchaseAvailable()) void syncNativePurchaseUser(sessionUserId).catch((err) => console.warn("RevenueCat:", err));
  }, [sessionUserId]);

  // An account's solve history: loaded once it appears (and this device's
  // pre-account history uploaded once), forgotten when it goes.
  const { user, profile, profileReady } = account;
  const userId = user?.id;
  useEffect(() => {
    if (userId) void ensureSolveHistory(userId);
    else clearSolveHistory();
  }, [userId]);

  // Mirror per-puzzle progress to the account (soloProgressSync.ts) while one
  // is signed in (every account since 2026-11-16, not only Plus): send what
  // this device holds, pull the other devices' records on appearance and
  // whenever the tab comes back.
  const syncId = userId ?? null;
  useEffect(() => {
    if (!syncId) {
      stopProgressSync();
      stopPrefsSync();
      return;
    }
    startProgressSync(syncId);
    void pullProgress(syncId).then(() => uploadLocalProgress(syncId));
    // The account's small preferences travel the same way (accountPrefs.ts).
    startPrefsSync(syncId);
    void pullPrefs(syncId);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void pullProgress(syncId);
      void pullPrefs(syncId);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [syncId]);

  // First sign-in: once the profile lookup settles with no username, ask for one —
  // unless the sign-in was the paywall's own first step (the apps ask for an account
  // before a purchase): then the Plus view stays put and the plans appear in place,
  // and the username can wait for the account page's "Choose a username".
  useEffect(() => {
    if (!justReturned || !user || !profileReady) return;
    setJustReturned(false);
    if (!profile && sheet?.view !== "plus") setSheet({ view: "username", placement: "first-sign-in" });
  }, [justReturned, user, profile, profileReady, sheet?.view]);

  const signedIn = !!user;
  const openAccount = useCallback(
    ({ view, ...opts }: OpenAccountOptions = {}) => {
      if (view) setSheet({ view, ...opts });
      else if (signedIn) navigate("/account");
      else setSheet({ view: "account", ...opts });
    },
    [signedIn, navigate],
  );
  const openPaywall = useCallback((opts: OpenPaywallOptions) => {
    if (!plusEnabled()) return;
    track("paywall_viewed", { placement: opts.placement, feature: opts.feature });
    setSheet({ view: "plus", placement: opts.placement, feature: opts.feature, returnTo: opts.returnTo });
  }, []);
  const close = useCallback(() => setSheet(null), []);
  const signIn = useCallback(async (provider: AuthProvider, opts: { placement?: string; returnTo?: string } = {}) => {
    track("account_sign_in_started", { provider, placement: opts.placement ?? "menu" });
    const outcome = await signInWith(provider, { returnTo: opts.returnTo });
    if (outcome === "signed-in") setJustReturned(true);
    return outcome;
  }, []);

  const value = useMemo<AccountContextValue>(() => ({ ...account, available, openAccount, openPaywall, signIn, sheetOpen: sheet !== null }), [account, available, openAccount, openPaywall, signIn, sheet]);

  return (
    <AccountContext.Provider value={value}>
      {children}
      <Presence>{sheet && available && (
        <AccountSheet
          account={value}
          initialView={sheet.view}
          initialError={sheet.error ?? null}
          returnTo={sheet.returnTo}
          placement={sheet.placement ?? "menu"}
          onClose={close}
          onSignedIn={() => setJustReturned(true)}
        />
      )}</Presence>
    </AccountContext.Provider>
  );
}

/** The account context, or null outside the provider (tests, isolated trees). */
export function useMaybeAccount(): AccountContextValue | null {
  return useContext(AccountContext);
}

export function useAccountContext(): AccountContextValue {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error("useAccountContext must be used within AccountProvider");
  return ctx;
}
