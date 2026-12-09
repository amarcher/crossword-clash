import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "../../components/LanguageSwitcher";
import { PageShell } from "../../components/PageShell";
import { Card, TransitionLink } from "../../components/ui";
import { LEGAL_CONTENT, LEGAL_LAST_UPDATED, type LegalDoc } from "./legalContent";
import { useEffect, useState } from "react";
import { loadTypingLog } from "../../lib/typingLog";

interface LegalPageProps {
  kind: "privacy" | "terms" | "support" | "copyright";
}

export function LegalPage({ kind }: LegalPageProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("es") ? "es" : "en";
  const doc: LegalDoc = LEGAL_CONTENT[lang][kind];
  // The document title comes from the shared route meta (src/lib/pageMeta.ts,
  // applied in main.tsx and written by the prerender), not from here.
  const title = t(`legal.${kind}Title`);

  // The typing log (src/lib/typingLog.ts) has no other way in from the apps,
  // which have no address bar. Read after mount: this page is prerendered.
  const [hasTypingLog, setHasTypingLog] = useState(false);
  useEffect(() => {
    setHasTypingLog(kind === "support" && loadTypingLog().length > 0);
  }, [kind]);

  return (
    <PageShell as="main" width="2xl" bar={{ backLabel: t("legal.back"), right: <LanguageSwitcher /> }}>
      <Card className="mt-4 p-5 leading-relaxed text-ink-soft sm:mt-6 sm:p-8">
        <article>
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink">{title}</h1>
          <p className="mb-6 mt-1.5 text-sm text-muted">
            {t("legal.lastUpdated", { date: LEGAL_LAST_UPDATED })}
          </p>
          <p className="mb-8 text-base">{doc.intro}</p>
          {doc.sections.map((section) => (
            <section key={section.heading} className="mb-7">
              <h2 className="mb-2 font-display text-lg font-semibold text-ink">{section.heading}</h2>
              {section.paragraphs?.map((p) => (
                <p key={p} className="mb-3 break-words">
                  {p}
                </p>
              ))}
              {section.items && (
                <ul className="mb-3 list-disc space-y-2 pl-5 marker:text-subtle">
                  {section.items.map((item) => (
                    <li key={item} className="break-words">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          <nav aria-label={t("legal.footerLabel")} className="flex gap-4 border-t border-line pt-4 text-sm">
            {(["privacy", "terms", "support", "copyright"] as const)
              .filter((other) => other !== kind)
              .map((other) => (
                <TransitionLink
                  key={other}
                  to={`/${other}`}
                  className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-500 focus-visible:outline-2 focus-visible:outline-brand-500"
                >
                  {t(`legal.${other}`)}
                </TransitionLink>
              ))}
          </nav>
          {hasTypingLog && (
            <TransitionLink to="/typing-log" className="inline-flex min-h-11 items-center text-sm text-muted underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-500">
              Typing log
            </TransitionLink>
          )}
        </article>
      </Card>
    </PageShell>
  );
}
