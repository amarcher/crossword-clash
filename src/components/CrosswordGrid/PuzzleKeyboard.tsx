import { useMemo, useRef, type MouseEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import type { NavigationActions } from "./CrosswordGrid";
import { nearestGrownKey } from "../../lib/keyTargets";
import { noteCorrection, noteMiss, notePress } from "../../lib/typingLog";

interface PuzzleKeyboardProps {
  actions: NavigationActions;
  disabled?: boolean;
  allowDelete?: boolean;
  /**
   * The letters the next press is most likely meant to be (src/lib/keyTargets.ts).
   * A finger that lands on another letter's key, close to one of these, types that one.
   */
  likely?: readonly string[];
}

/**
 * How long after a pointer lifts its `click` may still arrive. The click that
 * belongs to a press we already handled is dropped; one outside this window
 * (or with no press before it) is a key press made some other way and runs.
 */
export const CLICK_AFTER_POINTER_MS = 700;

/** A press in progress: its click, whenever it comes, is not a second press. */
const HELD = Number.POSITIVE_INFINITY;

/**
 * Keys act when the finger lands, not on `click`. A phone makes a click only
 * out of a lone finger's tap: when a second thumb lands before the first has
 * lifted (ordinary fast typing), neither touch becomes a click, the letters
 * are lost, and every letter after them is typed one square early — which
 * under autocheck is a refusal of a correct letter. Each touch has its own
 * `pointerdown`, overlapping or not.
 *
 * `click` stays for what has no pointer: Enter / Space on a focused key,
 * switch control, a screen reader's activate. `pressed` remembers per key
 * when its pointer went down (HELD) and came up, so the click a tap also
 * produces is recognised and dropped instead of typing the letter twice.
 *
 * That click does not always come to the key the finger landed on: the phone
 * aims a tap's click from the whole touch, and for a finger near the line
 * between two keys it can pick the neighbour (Andrew's typing log, 2026-12-10:
 * 19 of 300 refusals were a click on the key beside the one pressed 55-130 ms
 * before; four of them a second letter after a correct one). So a click on any
 * key soon after a pointer touched or left any key (`lastPointer`) is that
 * touch's click, never a press of its own.
 */
function usePressHandlers(disabled: boolean, likely: readonly string[] | undefined, typeLetter: (letter: string) => void) {
  const pressed = useRef(new Map<string, number>());
  const lastPointer = useRef(Number.NEGATIVE_INFINITY);
  // Read when a finger lands, so a letter typed since the last render is not aimed at the square before.
  const aim = useRef({ likely, typeLetter });
  aim.current = { likely, typeLetter };
  return useMemo(() => {
    const lift = (id: string) => (event: PointerEvent<HTMLButtonElement>) => {
      if (!pressed.current.has(id)) return;
      pressed.current.set(id, event.timeStamp);
      lastPointer.current = event.timeStamp;
    };
    return (id: string, run: () => void) => ({
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
        // Keeps focus where it is (no focus ring walking the keys, no scroll).
        event.preventDefault();
        if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
        pressed.current.set(id, HELD);
        lastPointer.current = event.timeStamp;
        if (id.length !== 1) { run(); return; }
        // A finger (not a mouse) on a letter next to a likely one, inside that key's grown target, means the likely one.
        const { likely, typeLetter } = aim.current;
        let letter = id;
        let box = event.currentTarget.getBoundingClientRect();
        if (likely?.length && !likely.includes(id) && event.pointerType !== "mouse") {
          const keyboard = event.currentTarget.closest(".puzzle-keyboard");
          const boxes = likely.map((l) => keyboard?.querySelector(`[data-key="${l}"]`)?.getBoundingClientRect());
          const hit = nearestGrownKey(event.clientX, event.clientY, boxes);
          if (hit >= 0) {
            letter = likely[hit];
            box = boxes[hit]!;
            noteCorrection(id);
          }
        }
        // Letters tell the typing log where in the key the finger landed.
        notePress({
          letter, at: event.timeStamp, source: "keys",
          dx: box.width ? (event.clientX - box.left) / box.width - 0.5 : undefined,
          dy: box.height ? (event.clientY - box.top) / box.height - 0.5 : undefined,
        });
        if (letter === id) run();
        else typeLetter(letter);
      },
      onPointerUp: lift(id),
      onPointerCancel: lift(id),
      onPointerLeave: lift(id),
      onClick: (event: MouseEvent<HTMLButtonElement>) => {
        const at = pressed.current.get(id);
        if (at !== undefined) {
          pressed.current.delete(id);
          if (at === HELD || event.timeStamp - at < CLICK_AFTER_POINTER_MS) return;
        }
        // The click of a touch that landed on the key next door.
        if (event.timeStamp - lastPointer.current < CLICK_AFTER_POINTER_MS) return;
        if (disabled) return;
        if (id.length === 1) notePress({ letter: id, at: event.timeStamp, source: "click" });
        run();
      },
    });
  }, [disabled]);
}

/** Always-visible game controls: no text field, OS keyboard, or autocomplete. */
export function PuzzleKeyboard({ actions, disabled = false, allowDelete = true, likely }: PuzzleKeyboardProps) {
  const { t } = useTranslation();
  const press = usePressHandlers(disabled, likely, actions.inputLetter);
  return (
    <div className="puzzle-keyboard" role="group" aria-label={t("keyboard.label")}
      // A touch on the keyboard that found no key: the typing log counts it.
      onPointerDown={(event) => { if (!disabled && !(event.target as Element).closest("button")) noteMiss(); }}>
      {["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"].map((row, index) => (
        <div className={`puzzle-keyboard-row puzzle-keyboard-row-${index}`} key={row}>
          {index === 2 && (
            <button type="button" className="puzzle-key puzzle-key-action" disabled={disabled}
              {...press("direction", actions.toggleDirection)}
              aria-label={t("keyboard.switchDirection")}>
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path d="M4 6h15m-4-4 4 4-4 4M6 11v10m-4-4 4 4 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          {[...row].map(letter => (
            <button type="button" className="puzzle-key" key={letter} data-key={letter} disabled={disabled}
              {...press(letter, () => actions.inputLetter(letter))}>
              {letter}
            </button>
          ))}
          {index === 2 && (
            <button type="button" className="puzzle-key puzzle-key-action" disabled={disabled}
              {...press("action", allowDelete ? actions.deleteLetter : actions.nextWord)}
              aria-label={t(allowDelete ? "keyboard.delete" : "clueBar.nextClue")}>
              {allowDelete ? (
                <svg aria-hidden="true" width="26" height="24" viewBox="0 0 26 24" fill="none">
                  <path d="M10 4h13v16H10L2 12l8-8Zm3 5 6 6m0-6-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
                </svg>
              ) : <span aria-hidden="true">→</span>}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
