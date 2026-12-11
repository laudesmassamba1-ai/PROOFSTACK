import {
  type AnalysisTargetType,
  capabilitiesForModule,
  PROJECT_TYPES,
  type ProjectType,
  planAnalysis,
  type ScanModule,
} from "@proofcore/core";
import { useMemo, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { RingGauge } from "./charts.js";

/**
 * The simulator: what would actually run, before anything runs.
 *
 * This is the one screen where the product can answer "what do I get" without spending a
 * scan, and it answers with the engine's own planner rather than an estimate. Change the
 * target type or the modules, and the numbers move because `planAnalysis` recomputed them
 * — not because a table in this file says so.
 *
 * What it deliberately does not do: predict a score, a finding count, or a duration. Those
 * depend on the site, and a simulator that guesses them would be the most convincing lie
 * in the product. It shows the shape of the analysis — how many checks, in which modules,
 * and what is refused with its reason — which is exactly what the planner knows.
 */

const TARGET_FOR_PROJECT: Record<ProjectType, AnalysisTargetType> = {
  site: "SITE",
  shop: "SITE",
  saas: "SITE",
  api: "API",
  local: "LOCAL_ENVIRONMENT",
};

const MODULE_LABELS: Record<string, string> = {
  world: "WORLD",
  flow: "FLOW",
  exit: "EXIT",
  fail: "FAIL",
  clean: "CLEAN",
  offense: "OFFENSE",
};

const ALL_MODULES: ScanModule[] = ["world", "flow", "exit", "fail", "clean", "offense"];

const PROJECT_COPY: Record<ProjectType, { fr: string; en: string }> = {
  site: { fr: "Un site vitrine ou un blog", en: "A marketing site or blog" },
  shop: { fr: "Une boutique en ligne", en: "An online shop" },
  saas: { fr: "Une application SaaS", en: "A SaaS application" },
  api: { fr: "Une API", en: "An API" },
  local: { fr: "Un projet local", en: "A local project" },
};

export function Simulator() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [projectType, setProjectType] = useState<ProjectType>("site");
  const [modules, setModules] = useState<ScanModule[]>(["world", "flow", "exit"]);

  const targetType = TARGET_FOR_PROJECT[projectType];

  const plan = useMemo(
    () => planAnalysis({ targetType, requestedModules: modules }),
    [targetType, modules]
  );

  // Per-module capability counts, restricted to what applies to this target. A module
  // that cannot run here counts zero and says so, instead of drawing an empty bar.
  const perModule = useMemo(
    () =>
      ALL_MODULES.map((module) => {
        const requested = modules.includes(module);
        const applicable = capabilitiesForModule(module).filter((capability) =>
          capability.compatibility.targetTypes.includes(targetType)
        ).length;
        return { module, requested, applicable };
      }),
    [modules, targetType]
  );

  const totalApplicable = perModule
    .filter((row) => row.requested)
    .reduce((sum, row) => sum + row.applicable, 0);
  const refused = plan.unavailable;

  const toggle = (module: ScanModule) => {
    setModules((current) =>
      current.includes(module) ? current.filter((item) => item !== module) : [...current, module]
    );
  };

  return (
    <div className="sim">
      <div className="sim-controls">
        <fieldset className="sim-field">
          <legend className="sim-legend">{fr ? "Ce que vous protégez" : "What you protect"}</legend>
          <div className="sim-chips">
            {PROJECT_TYPES.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={projectType === value}
                data-haptic="selection"
                className={`sim-chip${projectType === value ? " is-on" : ""}`}
                onClick={() => setProjectType(value)}
              >
                {PROJECT_COPY[value][fr ? "fr" : "en"]}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="sim-field">
          <legend className="sim-legend">{fr ? "Les modules" : "The modules"}</legend>
          <div className="sim-chips">
            {ALL_MODULES.map((module) => (
              <button
                key={module}
                type="button"
                aria-pressed={modules.includes(module)}
                data-haptic="selection"
                className={`sim-chip sim-chip-mono${modules.includes(module) ? " is-on" : ""}`}
                onClick={() => toggle(module)}
              >
                {MODULE_LABELS[module] ?? module.toUpperCase()}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="sim-result">
        <RingGauge
          value={totalApplicable}
          total={Math.max(1, totalApplicable)}
          label={fr ? "contrôles applicables" : "applicable checks"}
          fr={fr}
          tone="ink"
        />
        <div className="sim-figures">
          <p className="sim-figure">
            <span className="sim-figure-value">{totalApplicable}</span>
            <span className="sim-figure-label">
              {fr ? "contrôles tourneraient" : "checks would run"}
            </span>
          </p>
          <p className="sim-figure">
            <span className="sim-figure-value">{plan.applicableModules.length}</span>
            <span className="sim-figure-label">{fr ? "modules retenus" : "modules selected"}</span>
          </p>
          <p className="sim-figure">
            <span className="sim-figure-value">{refused.length}</span>
            <span className="sim-figure-label">{fr ? "modules écartés" : "modules excluded"}</span>
          </p>
        </div>
      </div>

      <ul className="sim-modules">
        {perModule.map((row) => {
          const max = Math.max(1, ...perModule.map((item) => item.applicable));
          const width = row.requested ? (row.applicable / max) * 100 : 0;
          return (
            <li key={row.module} className={`sim-module${row.requested ? "" : " is-off"}`}>
              <span className="sim-module-name">{MODULE_LABELS[row.module] ?? row.module}</span>
              <span className="sim-module-bar">
                <span className="sim-module-fill" style={{ width: `${width}%` }} />
              </span>
              <span className="sim-module-count">{row.requested ? row.applicable : "—"}</span>
            </li>
          );
        })}
      </ul>

      {refused.length > 0 ? (
        <div className="sim-refused">
          <p className="sim-refused-title">
            {fr ? "Ce ne sera pas mesuré, et pourquoi" : "What will not be measured, and why"}
          </p>
          <ul>
            {refused.map((item) => (
              <li key={item.module}>
                <span className="sim-refused-module">{item.module.toUpperCase()}</span>
                <span className="sim-refused-reason">
                  {fr ? item.reason : `This module does not apply to a ${targetType} analysis.`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="sim-note">
        {fr
          ? "Ces nombres sortent du registre de capacités, pas d'une estimation. Le simulateur ne prédit ni score, ni durée, ni nombre de constats : cela dépend de votre site."
          : "These numbers come from the capability registry, not an estimate. The simulator predicts no score, no duration and no finding count: those depend on your site."}
      </p>
    </div>
  );
}
