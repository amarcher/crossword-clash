import type { ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { useTranslation } from "react-i18next";
import { PAGE_GUTTER } from "../PageShell";
import { setHardwareKeyboard, useHardwareKeyboard } from "../../lib/inputModality";
import { useKeyboardInset } from "../../hooks/useKeyboardInset";
import { isMacApp } from "../../lib/platform";

interface GameLayoutProps {
  header: ReactNode;
  grid: ReactNode;
  clues: ReactNode;
  mobileClueBar?: ReactNode;
  keyboard?: ReactNode;
  /**
   * The apps only: what stands in for the clue column where it is hidden (a
   * phone, or a short landscape screen), at the foot of the screen. The
   * website runs `clues` under the grid instead, so it never shows this.
   */
  footer?: ReactNode;
  /** The header's second row while playing (a race's strip). */
  strip?: ReactNode;
  /**
   * A finished puzzle's notice ("You solved this · Clear & redo"). Where the
   * in-app keys are on screen it covers them, at their size, and the strip
   * stays, so nothing above moves at the finish (Andrew, 2026-12-01); anywhere
   * else it takes the strip's place in the header, at the strip's height.
   */
  finished?: (overKeys: boolean) => ReactNode;
}

/**
 * The apps' play screen: header, grid (with the clue list beside it from 768px),
 * and a footer with the clue bar and the in-app keyboard. Once a physical
 * keyboard is used the in-app keys give way to a "Show keyboard" button, and
 * where the clue list is on screen the clue bar goes too (Tab, Space and the
 * arrows do its job) — see `inputModality.ts`. On a Mac (`isMacApp`) there is
 * always a keyboard: the in-app keys and the button that brings them back are
 * never drawn, so the board does not resize at the first key press.
 */
export function NativeGameLayout({ header, grid, clues, mobileClueBar, keyboard, footer, strip, finished }: GameLayoutProps) {
  const { t } = useTranslation();
  const mac = isMacApp();
  const used = useHardwareKeyboard();
  const hardware = mac || used;
  const keysShown = !hardware && !!keyboard;
  const overKeys = keysShown && !!finished;
  return (
    <div className="native-game-layout" data-keyboard={hardware ? "hardware" : "screen"}>
      <header className="native-game-header">{header}{overKeys ? strip : (finished?.(false) ?? strip)}</header>
      <main className="native-game-main">
        <div className="native-grid-slot">{grid}</div>
        <aside className="native-game-clues">{clues}</aside>
      </main>
      <footer className="native-game-controls">
        {footer && <div className="native-game-footer">{footer}</div>}
        {mobileClueBar}
        {mac ? null : hardware && keyboard ? (
          <div className="native-keyboard-toggle">
            <button type="button" onClick={() => setHardwareKeyboard(false)}>
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none">
                <rect x="2.5" y="6" width="19" height="12" rx="2" stroke="currentColor" strokeWidth="1.6" />
                <path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M8 14h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              {t("keyboard.show")}
            </button>
          </div>
        ) : overKeys ? (
          <div className="native-keys-finished">
            <div inert aria-hidden="true">{keyboard}</div>
            <div className="native-keys-finished-panel">{finished(true)}</div>
          </div>
        ) : keyboard}
      </footer>
    </div>
  );
}

export function GameLayout(props: GameLayoutProps) {
  if (Capacitor.isNativePlatform()) return <NativeGameLayout {...props} />;
  return <WebGameLayout {...props} />;
}

/**
 * The website's play screen. On a phone `main` is the scroller: the grid
 * fills the width and never shrinks, so with the keyboard up its bottom rows
 * sit under the keys — the scroller is padded by the keyboard inset so they
 * can scroll up past it, and CrosswordGrid scrolls the active cell into view
 * (only when it is hidden).
 */
function WebGameLayout({ header, grid, clues, mobileClueBar, strip, finished }: GameLayoutProps) {
  const keyboardInset = useKeyboardInset();
  return (
    <div className={`h-dvh bg-canvas flex flex-col overflow-hidden ${mobileClueBar ? "grid-offset-mobile" : ""}`}>
      {/* Same gutter as PageShell, so the title sits where the menu and inner pages put their content. */}
      <header className={`bg-surface border-b border-line py-2 md:py-3 shrink-0 ${PAGE_GUTTER}`}>
        {header}
        {finished?.(false) ?? strip}
      </header>
      <main
        className={`flex-1 flex flex-col md:flex-row gap-2 md:gap-6 p-2 md:p-6 min-h-0 w-full items-center overflow-y-auto overscroll-contain md:overflow-hidden ${mobileClueBar ? "pb-14 md:pb-6" : ""}`}
        style={mobileClueBar && keyboardInset > 0 ? { paddingBottom: `calc(3.5rem + ${keyboardInset}px)` } : undefined}
      >
        {/* Phones size the grid from stable svh math (keyboard-safe). From md up
            the slot is a size container and the grid fills its shorter side. */}
        <div className="shrink-0 [--grid-w-offset:1rem] md:flex md:flex-1 md:self-stretch md:min-w-0 md:items-start md:justify-center md:[container-type:size] md:[--native-grid-size:min(100cqw,100cqh)]">
          {grid}
        </div>
        {/* On a phone the clue lists run at their full height under the grid and the page (main) scrolls: squeezed into what the grid left, they were cut off mid-line with rows too small to tap. */}
        <aside className="min-w-48 self-stretch max-md:flex-none md:min-h-0 md:overflow-hidden md:flex-none md:w-[clamp(300px,34vw,500px)]">
          {clues}
        </aside>
      </main>
      {mobileClueBar}
    </div>
  );
}
