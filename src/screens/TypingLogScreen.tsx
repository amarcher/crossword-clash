import { useState } from "react";
import { PageShell } from "../components/PageShell";
import { clearTypingLog, countByCause, loadCorrections, loadTypingLog, type RefusalCause, type RefusalEntry } from "../lib/typingLog";

/**
 * This device's refused letters (src/lib/typingLog.ts). A diagnostic page,
 * reached by its address only and written in English only: it is for reading
 * off a test phone, not for players.
 */
const CAUSES: { cause: RefusalCause; label: string; meaning: string }[] = [
  { cause: "next", label: "One square early", meaning: "Right for the next open square: the press before it was lost." },
  { cause: "repeat", label: "Typed twice", meaning: "Same letter as the one just accepted, within 150 ms." },
  { cause: "neighbour", label: "Neighbouring key", meaning: "Next to the expected letter on the keyboard." },
  { cause: "other", label: "Other", meaning: "None of the above: most likely a wrong guess." },
];

const offset = (n: number | undefined) => (n === undefined ? "" : n.toFixed(2));
const time = (t: number) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function TypingLogScreen() {
  const [entries, setEntries] = useState<RefusalEntry[]>(loadTypingLog);
  const [corrections, setCorrections] = useState(loadCorrections);
  const [copied, setCopied] = useState(false);
  const counts = countByCause(entries);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(entries));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const button = "min-h-11 rounded-lg border border-neutral-300 bg-white px-4 text-sm font-medium text-ink";
  return (
    <PageShell as="main" width="2xl" bar={{ backLabel: "Back" }}>
      <div className="py-6 text-ink">
      <h1 className="text-xl font-semibold">Refused letters on this device</h1>
      <p className="mt-1 text-sm text-ink-soft">The last {entries.length} letters autocheck refused, newest first.</p>
      <dl className="mt-4 grid gap-2 sm:grid-cols-2">
        {CAUSES.map(({ cause, label, meaning }) => (
          <div key={cause} className="rounded-lg border border-neutral-200 bg-white p-3">
            <dt className="text-sm font-medium">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{counts[cause]}</dd>
            <dd className="text-xs text-ink-soft">{meaning}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm">Touches on a neighbouring key taken as the square's letter: <span className="font-semibold tabular-nums">{corrections}</span></p>
      <div className="mt-4 flex gap-2">
        <button type="button" className={button} onClick={copy}>{copied ? "Copied" : "Copy as JSON"}</button>
        <button type="button" className={button} onClick={() => { clearTypingLog(); setEntries([]); setCorrections(0); setCopied(false); }}>Clear</button>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="text-xs text-ink-soft">
            <tr>
              <th className="py-1 pr-3 font-medium">When</th>
              <th className="py-1 pr-3 font-medium">Cause</th>
              <th className="py-1 pr-3 font-medium">Typed</th>
              <th className="py-1 pr-3 font-medium">Wanted</th>
              <th className="py-1 pr-3 font-medium">Next</th>
              <th className="py-1 pr-3 font-medium">Before</th>
              <th className="py-1 pr-3 font-medium">Gap ms</th>
              <th className="py-1 pr-3 font-medium">dx</th>
              <th className="py-1 pr-3 font-medium">dy</th>
              <th className="py-1 pr-3 font-medium">Missed</th>
              <th className="py-1 font-medium">Mode</th>
            </tr>
          </thead>
          <tbody>
            {[...entries].reverse().map((e, i) => (
              <tr key={`${e.t}-${i}`} className="border-t border-neutral-200">
                <td className="py-1 pr-3 whitespace-nowrap">{time(e.t)}</td>
                <td className="py-1 pr-3">{e.cause}</td>
                <td className="py-1 pr-3">{e.typed}</td>
                <td className="py-1 pr-3">{e.expected}</td>
                <td className="py-1 pr-3">{e.next ?? ""}</td>
                <td className="py-1 pr-3">{e.prev ?? ""}</td>
                <td className="py-1 pr-3">{e.gapMs ?? ""}</td>
                <td className="py-1 pr-3">{offset(e.dx)}</td>
                <td className="py-1 pr-3">{offset(e.dy)}</td>
                <td className="py-1 pr-3">{e.misses ?? ""}</td>
                <td className="py-1">{e.mode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-ink-soft">dx and dy are where the touch landed in the key, from its centre: beyond ±0.5 is the key's margin. Positive dy is low.</p>
      </div>
    </PageShell>
  );
}
