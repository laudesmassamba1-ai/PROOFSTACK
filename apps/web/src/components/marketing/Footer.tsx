import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { LEAD_MODULES } from "../../lib/modules.js";
import { Wordmark } from "../brand/Logo.js";
import { ModuleShape } from "../brand/ModuleShape.js";

export function Footer() {
  const { t } = useI18n();
  return (
    <footer className="site-footer st-foot" data-theme="dark">
      <div>
        <div className="st-foot-top">
          <p className="v2-title">{t("footer.tagline")}</p>
          <ul className="st-foot-modules">
            {LEAD_MODULES.map((module) => (
              <li key={module}>
                <Link to={`/${module}`}>
                  <ModuleShape module={module} size={40} />
                  {module.toUpperCase()}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="st-foot-columns">
          <FooterColumn
            title={t("footer.product")}
            items={[
              { to: "/product", label: t("nav.product") },
              { to: "/pricing", label: t("nav.pricing") },
              { to: "/download", label: t("nav.download") },
            ]}
          />
          <FooterColumn
            title={t("footer.developers")}
            items={[
              { to: "/docs", label: t("nav.docs") },
              { to: "/changelog", label: t("nav.changelog") },
              { to: "/security", label: t("nav.security") },
            ]}
          />
          <FooterColumn
            title={t("footer.company")}
            items={[
              { to: "/support", label: t("footer.support") },
              { to: "/legal/notice", label: t("footer.notice") },
              { to: "/legal/terms", label: t("footer.terms") },
              { to: "/legal/sales", label: t("footer.sales") },
              { to: "/legal/privacy", label: t("footer.privacy") },
              { to: "/legal/cookies", label: t("footer.cookies") },
            ]}
          />
        </div>
        <div className="st-foot-end">
          <p>{t("footer.rights").replace("{year}", String(new Date().getFullYear()))}</p>
        </div>
        <FooterWord />
      </div>
    </footer>
  );
}

/** The word across the whole page: its pieces come together when the reader gets there. */
function FooterWord() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setSeen(true);
        observer.disconnect();
      },
      { threshold: 0.35 }
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="st-foot-word" data-seen={seen || undefined} ref={ref}>
      <Wordmark animate={seen} />
    </div>
  );
}

function FooterColumn({ title, items }: { title: string; items: { to: string; label: string }[] }) {
  return (
    <nav aria-label={title}>
      <h2>{title}</h2>
      <ul>
        {items.map((item) => (
          <li key={item.to}>
            <Link to={item.to}>{item.label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
