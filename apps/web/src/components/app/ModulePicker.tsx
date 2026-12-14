import { Check } from "lucide-react";
import { useI18n } from "../../i18n/index.js";
import { type AnyModule, LEAD_MODULES, MODULE_COPY } from "../../lib/modules.js";
import { ModuleShape } from "../brand/ModuleShape.js";

/**
 * Which checks to run. Nothing selected and everything selected mean the same thing, so
 * the first choice says it in a word: « Tout ».
 */
export function ModulePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: readonly AnyModule[];
  onChange: (modules: AnyModule[]) => void;
  disabled?: boolean;
}) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const all = value.length === 0;
  const toggle = (module: AnyModule) => {
    const next = value.includes(module)
      ? value.filter((item) => item !== module)
      : [...value, module];
    onChange(LEAD_MODULES.every((item) => next.includes(item)) ? [] : next);
  };
  return (
    <fieldset className="ws-picker" disabled={disabled}>
      <legend className="ws-label">
        {fr ? "Que faut-il contrôler ?" : "What should we check?"}
      </legend>
      <div className="ws-picker-row">
        <button
          type="button"
          className="ws-pick ws-pick-all"
          aria-pressed={all}
          onClick={() => onChange([])}
        >
          <span className="ws-pick-shapes" aria-hidden="true">
            {LEAD_MODULES.map((module) => (
              <ModuleShape key={module} module={module} size={11} />
            ))}
          </span>
          <strong>{fr ? "Tout" : "Everything"}</strong>
        </button>
        {LEAD_MODULES.map((module) => (
          <button
            key={module}
            type="button"
            className="ws-pick"
            aria-pressed={value.includes(module)}
            title={MODULE_COPY[module].question[locale]}
            onClick={() => toggle(module)}
          >
            <ModuleShape module={module} size={18} />
            <strong>{MODULE_COPY[module].name[locale]}</strong>
            <Check className="ws-pick-check" size={14} strokeWidth={2.5} aria-hidden="true" />
          </button>
        ))}
      </div>
    </fieldset>
  );
}
