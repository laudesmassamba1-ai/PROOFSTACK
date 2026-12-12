import { Award, CircleCheck, Flame, Layers, Sparkles, Target, Wrench, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { apiFetch } from "../../lib/api.js";

/**
 * The workspace's record, drawn from the server's progression ledger.
 *
 * Nothing here is decorative: every number is one the API computed from the
 * workspace's own runs and applied fixes. When the ledger is empty the console
 * says so instead of showing a zero dressed as an achievement.
 */

export type BadgeKey =
  | "first_scan"
  | "green_day"
  | "six_modules"
  | "streak_7"
  | "streak_30"
  | "runs_50"
  | "fixes_10"
  | "clean_sweep";

interface Progress {
  points: number;
  level: { index: number; floor: number; nextAt: number | null; toNext: number };
  streak: {
    current: number;
    best: number;
    todayActive: boolean;
    lastDay: string | null;
    days: string[];
  };
  totals: { runs: number; passedCases: number; fixesApplied: number; activeDays: number };
  badges: {
    key: BadgeKey;
    unlocked: boolean;
    at: string | null;
    progress: number;
    target: number;
  }[];
}

const BADGE_ICONS: Record<BadgeKey, typeof Flame> = {
  first_scan: Zap,
  green_day: CircleCheck,
  six_modules: Layers,
  streak_7: Flame,
  streak_30: Flame,
  runs_50: Target,
  fixes_10: Wrench,
  clean_sweep: Sparkles,
};

const LEVEL_NAMES = [
  "ws.progress.level.1",
  "ws.progress.level.2",
  "ws.progress.level.3",
  "ws.progress.level.4",
  "ws.progress.level.5",
  "ws.progress.level.6",
  "ws.progress.level.7",
] as const;

/** The 14 day keys the strip draws, today last, in UTC like the server. */
function recentDays(count = 14): string[] {
  const today = Date.now();
  return Array.from({ length: count }, (_, index) =>
    new Date(today - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10)
  );
}

export function ProgressConsole({
  workspaceId,
  onProgress,
}: {
  workspaceId: string;
  onProgress?: (progress: Progress) => void;
}) {
  const { t, locale, messages } = useI18n();
  const dictionary = messages as Record<string, string>;
  // A badge is earned on a day, not at a time: the date alone, in the reader's
  // language, without a bogus hour picked from a date-only string.
  const dayLabel = (iso: string) =>
    new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(`${iso.slice(0, 10)}T12:00:00.000Z`));
  const [progress, setProgress] = useState<Progress | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    apiFetch<Progress & { workspaceId: string }>(`/api/v1/progress?workspaceId=${workspaceId}`)
      .then((data) => {
        if (cancelled) return;
        setProgress(data);
        onProgress?.(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, onProgress]);

  if (failed) {
    return (
      <section className="proof-console proof-console-flat" aria-live="polite">
        <p className="proof-eyebrow">{t("ws.progress.eyebrow")}</p>
        <p className="proof-error">{t("ws.progress.unavailable")}</p>
      </section>
    );
  }

  if (!progress) {
    // A fixed-height skeleton: the page must not jump when the ledger arrives.
    return (
      <section className="proof-console proof-console-flat" aria-busy="true" aria-live="polite">
        <p className="proof-eyebrow">{t("ws.progress.eyebrow")}</p>
        <p className="proof-error">{t("ws.progress.loading")}</p>
      </section>
    );
  }

  const { level, streak, totals, badges } = progress;
  const levelName = dictionary[LEVEL_NAMES[level.index] ?? LEVEL_NAMES[0]];
  const span = level.nextAt === null ? 1 : level.nextAt - level.floor;
  const into = Math.max(0, progress.points - level.floor);
  const filled = level.nextAt === null ? 20 : Math.min(20, Math.round((into / span) * 20));
  const days = recentDays();
  const activeDays = new Set(streak.days);
  const unlocked = badges.filter((badge) => badge.unlocked).length;

  return (
    <section className="proof-console" aria-labelledby="proof-console-title">
      <div className="proof-console-head">
        <p className="proof-eyebrow" id="proof-console-title">
          {t("ws.progress.eyebrow")}
        </p>
        <p className="proof-badge-count">
          {t("ws.progress.badgesCount")
            .replace("{n}", String(unlocked))
            .replace("{total}", String(badges.length))}
        </p>
      </div>

      <div className="proof-console-grid">
        <div className="proof-level">
          <p className="proof-level-kicker">{t("ws.progress.levelLabel")}</p>
          <div className="proof-level-row">
            <span className="proof-level-number">{level.index + 1}</span>
            <div>
              <p className="proof-level-name">{levelName}</p>
              <p className="proof-level-points">
                {t("ws.progress.points").replace("{points}", String(progress.points))}
              </p>
            </div>
          </div>
          <div
            className="proof-meter"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={span}
            aria-valuenow={into}
            aria-label={t("ws.progress.toNext")
              .replace("{points}", String(level.toNext))
              .replace("{level}", String(level.index + 2))}
          >
            {Array.from({ length: 20 }, (_, index) => (
              <span key={index} className={index < filled ? "is-on" : ""} />
            ))}
          </div>
          <p className="proof-level-next">
            {level.nextAt === null
              ? t("ws.progress.maxLevel")
              : t("ws.progress.toNext")
                  .replace("{points}", String(level.toNext))
                  .replace("{level}", String(level.index + 2))}
          </p>
        </div>

        <div className="proof-streak">
          <div className="proof-streak-row">
            <span className="proof-streak-number" data-testid="progress-streak">
              {streak.current}
            </span>
            <div>
              <p className="proof-streak-label">
                <Flame size={15} aria-hidden /> {t("ws.progress.streakLabel")}
              </p>
              <p className="proof-streak-state">
                {streak.todayActive ? t("ws.progress.todayDone") : t("ws.progress.todayPending")}
              </p>
            </div>
          </div>
          <div className="proof-days" role="img" aria-label={t("ws.progress.stripLabel")}>
            {days.map((day) => (
              <span
                key={day}
                className={`proof-day${activeDays.has(day) ? " is-on" : ""}${
                  day === days.at(-1) ? " is-today" : ""
                }`}
                title={dayLabel(day)}
              />
            ))}
          </div>
          <p className="proof-streak-best">
            {t("ws.progress.best").replace("{n}", String(streak.best))}
            {" · "}
            {t("ws.progress.activeDays").replace("{n}", String(totals.activeDays))}
          </p>
        </div>
      </div>

      <dl className="proof-stats">
        <div>
          <dt>{t("ws.progress.runs")}</dt>
          <dd>{totals.runs}</dd>
        </div>
        <div>
          <dt>{t("ws.progress.passed")}</dt>
          <dd>{totals.passedCases}</dd>
        </div>
        <div>
          <dt>{t("ws.progress.fixes")}</dt>
          <dd>{totals.fixesApplied}</dd>
        </div>
      </dl>

      {totals.runs === 0 ? <p className="proof-empty">{t("ws.progress.empty")}</p> : null}

      <ul className="proof-badges">
        {badges.map((badge) => {
          const Icon = BADGE_ICONS[badge.key] ?? Award;
          const name = dictionary[`ws.progress.badge.${badge.key}`];
          const hint = dictionary[`ws.progress.badge.${badge.key}.hint`];
          return (
            <li
              key={badge.key}
              className={`proof-badge${badge.unlocked ? " is-earned" : ""}`}
              data-badge={badge.key}
              data-earned={badge.unlocked ? "true" : "false"}
            >
              <span className="proof-badge-icon" aria-hidden>
                <Icon size={17} />
              </span>
              <span className="proof-badge-name">{name}</span>
              <span className="proof-badge-hint">{hint}</span>
              {badge.unlocked ? (
                <span className="proof-badge-state is-earned">
                  {badge.at
                    ? t("ws.progress.earned").replace("{date}", dayLabel(badge.at))
                    : t("ws.progress.earnedToday")}
                </span>
              ) : (
                <span className="proof-badge-state">
                  <span className="proof-badge-bar" aria-hidden>
                    <span
                      style={{ width: `${Math.min(100, (badge.progress / badge.target) * 100)}%` }}
                    />
                  </span>
                  {badge.progress} / {badge.target}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      <p className="proof-rule">{t("ws.progress.rule")}</p>
    </section>
  );
}
