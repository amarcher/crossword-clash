import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { usePlusBadge } from "../../lib/plusBadges";

/** A scalloped seal: the radius rises and falls ten times around the circle, like a rosette. */
function sealPath(cx: number, cy: number, r: number, lobes: number, depth: number): string {
  const points: string[] = [];
  const steps = 160;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2 - Math.PI / 2;
    const radius = r * (1 - depth * (0.5 - 0.5 * Math.cos(lobes * a)));
    points.push(`${(cx + radius * Math.cos(a)).toFixed(2)},${(cy + radius * Math.sin(a)).toFixed(2)}`);
  }
  return `M${points.join("L")}Z`;
}

const SEAL = sealPath(12, 12, 11.6, 10, 0.16);

/** The gold seal itself, undescribed: also the Plus mark inside controls that already say "Plus" (Andrew, 2026-11-13: option B of docs/plus-expansion/badge-options.html). */
export function PlusSeal({ size = "1em" }: { size?: string }) {
  const gradient = useId();
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: size, height: size }} className="inline-block shrink-0 align-[-0.12em]">
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd25a" />
          <stop offset="1" stopColor="#e09a00" />
        </linearGradient>
      </defs>
      <path d={SEAL} fill={`url(#${gradient})`} />
      <path d={SEAL} fill="none" stroke="#b07a00" strokeOpacity=".35" strokeWidth=".8" />
      <path d="M12 7.2v9.6M7.2 12h9.6" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

interface PlusBadgeProps {
  /** CSS size; follows the name's type size by default. */
  size?: string;
}

/**
 * The Plus badge after a name (docs/plus-expansion-spec.md §5): the seal,
 * named for a screen reader, and nothing to tap. It opened a "Crossword Clash
 * Plus member" popover until Andrew removed it (2026-12-09: "just silly").
 */
export function PlusBadge({ size = "0.95em" }: PlusBadgeProps) {
  const { t } = useTranslation();
  return (
    <span role="img" aria-label={t("plus.badgeLabel")} className="inline-flex">
      <PlusSeal size={size} />
    </span>
  );
}

/**
 * A name with its badge kept on the same line: `<PlusName userId=… >Sam</PlusName>`.
 * The badge shows when that person wears it (plusBadges.ts); the name itself is unchanged.
 */
export function PlusName({ userId, username, children }: { userId?: string | null; username?: string | null; children: ReactNode }) {
  const badge = usePlusBadge({ userId, username });
  if (!badge) return <>{children}</>;
  return (
    <span className="inline-flex max-w-full items-center gap-[0.25em] whitespace-nowrap">
      <span className="min-w-0 truncate">{children}</span>
      <PlusBadge />
    </span>
  );
}

/** Just the badge, for a name rendered elsewhere (beside a link, in a table cell): nothing when that person doesn't wear it. */
export function PlusBadgeFor({ userId, username }: { userId?: string | null; username?: string | null }) {
  return usePlusBadge({ userId, username }) ? <PlusBadge /> : null;
}
