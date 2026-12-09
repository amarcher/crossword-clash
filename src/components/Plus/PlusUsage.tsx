import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchPlusUsage, nearLimit, type PlusUsage as Usage } from "../../lib/studioUsage";

/**
 * A subscriber's monthly usage, shown only once a cap is close (80%): the caps
 * are high and not advertised, so most subscribers never see this.
 */
export function PlusUsage({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => {
    let live = true;
    void fetchPlusUsage(userId).then((u) => {
      if (live) setUsage(u);
    });
    return () => {
      live = false;
    };
  }, [userId]);
  if (!usage) return null;
  const rows = [
    { key: "drafts", label: t("plus.usageDrafts"), ...usage.drafts },
    { key: "host", label: t("plus.usageHost"), ...usage.hostMinutes },
  ].filter(nearLimit);
  if (rows.length === 0) return null;
  return (
    <div className="mb-4 border-b border-line pb-4" data-testid="plus-usage">
      <h3 className="text-sm font-bold text-ink">{t("plus.usageTitle")}</h3>
      <ul className="mt-2 grid gap-3">
        {rows.map((r) => {
          const used = Math.min(r.used, r.limit);
          return (
            <li key={r.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-ink-soft">{r.label}</span>
                <span className="tabular-nums text-muted">{t("plus.usageOf", { used, limit: r.limit })}</span>
              </div>
              <div
                role="meter"
                aria-label={r.label}
                aria-valuemin={0}
                aria-valuemax={r.limit}
                aria-valuenow={used}
                className="mt-1 h-2 overflow-hidden rounded-full bg-surface-sunken"
              >
                <div className="h-full rounded-full bg-gold-500" style={{ width: `${(used / r.limit) * 100}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted">{t("plus.usageResets")}</p>
    </div>
  );
}
