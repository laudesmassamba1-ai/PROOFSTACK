import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n/index.js";
import {
  countVerdicts,
  observedText,
  type PublicFinding,
  verdictOf,
} from "../../lib/publicScan.js";
import { type SitePage, splitShared } from "../../lib/sitePages.js";
import { StatusMark } from "../v2/StatusMark.js";
import type { ReportCopy } from "./ScanReport.js";

const FIRST = 25;

/** Every page the scan opened, worst first, and what is wrong on each. */
export function SitePages({
  pages,
  skipped,
  truncated,
  sessionLost = false,
  controls,
}: {
  pages: SitePage[];
  skipped: { url: string; reason: string }[];
  truncated: boolean;
  sessionLost?: boolean | undefined;
  controls: Record<string, ReportCopy>;
}) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [all, setAll] = useState(false);
  const { shared, own } = splitShared(pages);
  const rows = pages
    .map((page) => ({ page, counts: countVerdicts(own.get(page.url) ?? []) }))
    .sort(
      (a, b) =>
        Number(b.page.measured) - Number(a.page.measured) ||
        b.counts.fail - a.counts.fail ||
        b.counts.warn - a.counts.warn
    );
  const members = pages.filter((page) => page.access === "member").length;
  const visitors = pages.filter((page) => page.access === "public").length;
  const measured = pages.filter((page) => page.measured).length;
  const total = pages.length + skipped.length;
  const path = (url: string) => {
    try {
      const { pathname, search, hash } = new URL(url);
      return `${pathname}${search}${hash}`;
    } catch {
      return url;
    }
  };

  const findings = (items: PublicFinding[]) => (
    <ul className="site-page-findings">
      {items.map((item) => (
        <li key={`${item.module}-${item.id}`}>
          <StatusMark verdict={verdictOf(item)} locale={locale} />
          <span>
            <strong>{controls[`${item.module}:${item.id}`]?.title ?? item.id}</strong>
            <small>{observedText(item.observed, locale)}</small>
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <section className="site-pages" aria-labelledby="site-pages-title">
      <h2 id="site-pages-title">{fr ? "Page par page" : "Page by page"}</h2>
      <p className="ws-muted">
        {fr
          ? `${measured} ${measured > 1 ? "pages contrôlées" : "page contrôlée"} sur ${total}. Une page non lue n'est pas une page saine.`
          : `${measured} of ${total} ${total > 1 ? "pages" : "page"} checked. A page left unread is not a healthy page.`}
        {members > 0
          ? fr
            ? ` Avant connexion : ${visitors}. Après connexion : ${members}.`
            : ` Before signing in: ${visitors}. After signing in: ${members}.`
          : ""}
        {sessionLost
          ? fr
            ? " Le site a fermé la session plusieurs fois : des pages privées peuvent manquer."
            : " The site closed the session several times: private pages may be missing."
          : ""}
        {truncated
          ? fr
            ? " Le scan s'est arrêté au nombre de pages choisi."
            : " The scan stopped at the number of pages you chose."
          : ""}
      </p>
      {shared.length > 0 ? (
        <details className="site-pages-shared">
          <summary>
            <span className="site-page-name">
              <strong>{fr ? "Sur toutes les pages" : "On every page"}</strong>
              <small>
                {fr ? "À corriger une fois, au niveau du site" : "To fix once, for the whole site"}
              </small>
            </span>
            <span className="site-page-summary">
              {shared.length} {shared.length > 1 ? "points" : "point"}
            </span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          {findings(shared)}
        </details>
      ) : null}
      <ul>
        {rows.slice(0, all ? rows.length : FIRST).map(({ page, counts }) => {
          const wrong = own.get(page.url) ?? [];
          const summary = !page.measured
            ? fr
              ? "Non lue"
              : "Unread"
            : wrong.length === 0
              ? shared.length > 0
                ? fr
                  ? "Rien de plus"
                  : "Nothing more"
                : fr
                  ? "Rien à corriger"
                  : "Nothing to fix"
              : [
                  counts.fail > 0
                    ? `${counts.fail} ${fr ? (counts.fail > 1 ? "échecs" : "échec") : counts.fail > 1 ? "failures" : "failure"}`
                    : "",
                  counts.warn > 0
                    ? `${counts.warn} ${fr ? (counts.warn > 1 ? "alertes" : "alerte") : counts.warn > 1 ? "warnings" : "warning"}`
                    : "",
                ]
                  .filter(Boolean)
                  .join(", ");
          const head = (
            <>
              <span className="site-page-name">
                <strong>{path(page.url)}</strong>
                {page.title ? <small>{page.title}</small> : null}
              </span>
              {page.access === "member" ? (
                <span className="site-page-access">{fr ? "Après connexion" : "Signed in"}</span>
              ) : null}
              {page.status >= 400 ? (
                <span className="site-page-status">HTTP {page.status}</span>
              ) : null}
              <span className="site-page-summary" data-bad={counts.fail > 0 || undefined}>
                {summary}
              </span>
            </>
          );
          return (
            <li key={page.url}>
              {wrong.length > 0 ? (
                <details>
                  <summary>
                    {head}
                    <ChevronDown size={18} aria-hidden="true" />
                  </summary>
                  {findings(wrong)}
                </details>
              ) : (
                <div className="site-page-row">{head}</div>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length > FIRST && !all ? (
        <button type="button" className="app-btn" onClick={() => setAll(true)}>
          {fr ? `Voir les ${rows.length} pages` : `See all ${rows.length} pages`}
        </button>
      ) : null}
      {skipped.length > 0 ? (
        <details className="site-pages-skipped">
          <summary>
            {fr
              ? `Adresses laissées de côté : ${skipped.length}`
              : `Addresses left out: ${skipped.length}`}
          </summary>
          <ul>
            {skipped.slice(0, 50).map((entry) => (
              <li key={entry.url}>{path(entry.url)}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
