import type { AnyModule } from "../../lib/modules.js";

/**
 * One flat shape per module: disc, arch, quarter, triangle, bar.
 *
 * The shape is what identifies a module at a glance; the colour says nothing about which
 * module it is, only whether something failed.
 */
const PATHS: Record<AnyModule, string> = {
  world: "M50 6a44 44 0 1 1 0 88a44 44 0 1 1 0-88Z",
  flow: "M6 94V50a44 44 0 0 1 88 0v44H68V50a18 18 0 0 0-36 0v44Z",
  exit: "M8 92V8a84 84 0 0 1 84 84Z",
  fail: "M50 10 96 90H4Z",
  clean: "M4 34h92v32H4Z",
  offense: "M50 6 94 50 50 94 6 50Z",
};

export function ModuleShape({
  module,
  size = 24,
  outline = false,
  className,
}: {
  module: AnyModule;
  size?: number;
  /** Not measured yet: the same shape, drawn but not filled. */
  outline?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={PATHS[module]}
        fill={outline ? "none" : "currentColor"}
        stroke={outline ? "currentColor" : "none"}
        strokeWidth={outline ? 8 : 0}
        strokeDasharray={outline ? "16 10" : undefined}
      />
    </svg>
  );
}
