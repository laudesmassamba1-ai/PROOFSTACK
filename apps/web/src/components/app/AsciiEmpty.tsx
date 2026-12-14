import { LEAD_MODULES } from "../../lib/modules.js";
import { ModuleShape } from "../brand/ModuleShape.js";

/**
 * The empty state: the five shapes, drawn and not filled.
 *
 * Everywhere in the product a dashed outline means "nobody has checked yet". An empty list
 * says the same thing, so it uses the same drawing. The name is kept for its callers.
 */
export function AsciiEmpty() {
  return (
    <div className="empty-shapes" aria-hidden="true">
      {LEAD_MODULES.map((module) => (
        <ModuleShape key={module} module={module} size={36} outline />
      ))}
    </div>
  );
}
