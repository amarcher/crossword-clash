import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { PuzzleClue, Direction } from "../../types/puzzle";
import { Capacitor } from "@capacitor/core";
import { useKeyboardInset } from "../../hooks/useKeyboardInset";

interface MobileClueBarProps {
  activeClue: PuzzleClue | null;
  direction: Direction;
  onPrevWord: () => void;
  onNextWord: () => void;
  onOpenSheet: () => void;
  onToggleDirection: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function MobileClueBar({
  activeClue,
  direction,
  onPrevWord,
  onNextWord,
  onOpenSheet,
  onToggleDirection,
  inputRef,
}: MobileClueBarProps) {
  const { t } = useTranslation();
  const embedded = Capacitor.isNativePlatform();
  // Keep the clue bar above the virtual keyboard (0 in the apps and without visualViewport).
  const keyboardInset = useKeyboardInset();
  // The app's bar has one height (index.css); a clue that needs more than its two
  // lines is set smaller, measured before paint so the bar never shows it overflowing.
  const textRef = useRef<HTMLSpanElement>(null);
  const clueText = activeClue ? `${activeClue.number}. ${activeClue.text}` : null;
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!embedded || !el) return;
    const fit = () => {
      el.removeAttribute("data-long");
      if (el.scrollHeight > el.clientHeight + 1) el.setAttribute("data-long", "");
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [embedded, clueText]);

  return (
    <div
      className={embedded ? "native-clue-bar flex items-stretch" : "md:hidden fixed left-0 right-0 bottom-0 flex items-stretch h-12 bg-surface border-t border-line shadow-[0_-4px_16px_-8px_rgb(20_26_38/0.12)] z-50 transition-[bottom] duration-100 ease-out"}
      style={embedded ? undefined : { bottom: `${keyboardInset}px` }}
    >
      <button
        onClick={() => { onPrevWord(); inputRef?.current?.focus(); }}
        className="w-11 flex items-center justify-center text-muted active:bg-surface-sunken shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-inset"
        aria-label={t('clueBar.previousClue')}
      >
        <svg width="18" height="18" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8L10 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <button
        onClick={() => { onToggleDirection(); inputRef?.current?.focus(); }}
        className="shrink-0 flex items-center justify-center px-1.5 active:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-inset"
        aria-label={t('clueBar.directionLabel', { direction: direction === "across" ? t('clueBar.directionAcross') : t('clueBar.directionDown') })}
      >
        <span
          className="text-xs font-bold w-6 h-6 flex items-center justify-center rounded bg-gold-100 text-ink"
        >
          {direction === "across" ? t('clueBar.directionAbbrevAcross') : t('clueBar.directionAbbrevDown')}
        </span>
      </button>

      <button
        onClick={onOpenSheet}
        className="flex-1 min-w-0 flex items-center text-left px-2 active:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-inset"
      >
        {activeClue ? (
          <span ref={textRef} className="text-[15px] font-medium text-ink line-clamp-2 leading-tight">
            {clueText}
          </span>
        ) : (
          <span className="text-sm text-subtle">{t('clueBar.tapToStart')}</span>
        )}
      </button>

      <button
        onClick={() => { onNextWord(); inputRef?.current?.focus(); }}
        className="w-11 flex items-center justify-center text-muted active:bg-surface-sunken shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-inset"
        aria-label={t('clueBar.nextClue')}
      >
        <svg width="18" height="18" viewBox="0 0 16 16" fill="none">
          <path d="M6 3L11 8L6 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}
