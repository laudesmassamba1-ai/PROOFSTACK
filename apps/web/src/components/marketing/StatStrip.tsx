import { type MessageKey, useI18n } from "../../i18n/index.js";

/**
 * Quiet stats strip under the hero. Every number is a structural fact the site
 * already states elsewhere — six modules, three commands from init to report,
 * the eleven shared entities behind the engine, four report formats — so the
 * strip adds no new claim, it just counts them up once when it first enters
 * the viewport.
 *
 * Les valeurs ne s'animent pas : un compteur qui défile à l'apparition est un
 * mouvement qui ne dit rien de plus que le chiffre lui-même, et il retarde la
 * lecture. Elles sont écrites, à leur taille, dès le premier pixel.
 */
const STATS: { value: number; label: MessageKey; note: string }[] = [
  { value: 5, label: "home.stats.modules", note: "WORLD · FLOW · EXIT · FAIL · CLEAN" },
  { value: 3, label: "home.stats.commands", note: "init → test → report" },
  { value: 11, label: "home.stats.entities", note: "project · run · finding · report…" },
  { value: 4, label: "home.stats.formats", note: "text · JSON · JUnit · HTML" },
];

function Stat({ value, label, note }: { value: number; label: MessageKey; note: string }) {
  const { t } = useI18n();

  return (
    <div className="stat-strip-item">
      <p className="stat-strip-value">{value}</p>
      <p className="stat-strip-label">{t(label)}</p>
      <p className="stat-strip-note">{note}</p>
    </div>
  );
}

export function StatStrip({ className = "" }: { className?: string }) {
  const { t } = useI18n();

  return (
    <section aria-label={t("home.stats.label")} className="mx-auto max-w-[1240px] px-5 lg:px-8">
      <div className={`stat-strip ${className}`}>
        {STATS.map((stat) => (
          <Stat key={stat.label} {...stat} />
        ))}
      </div>
    </section>
  );
}
