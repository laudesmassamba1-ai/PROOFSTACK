import { prefersReducedMotion } from "../motion/tokens.js";

/**
 * The motion of the workspace, and of the public pages, that CSS alone cannot express.
 *
 * Three gestures: the mark of a selection slides from the old choice to the new one, a row
 * unfolds from its own line, and a menu knows the point it was opened from. All of them are
 * decided here, once, so a screen only writes ordinary markup.
 *
 * Nothing moves for a person who works at the keyboard: they are faster than any animation.
 */
const OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const GROUPS = ".ws-segment, .app-sidebar, .app-tabbar, .scr-nav, .st-segment";

type Input = "key" | "pointer";

function selectedIn(record: MutationRecord): boolean | null {
  const node = record.target as Element;
  const now = node.getAttribute(record.attributeName ?? "");
  const on = (value: string | null) => value === "true" || value === "page" || value === "location";
  if (on(now) === on(record.oldValue)) return null;
  return on(now);
}

/** The new mark starts where the old one was, then goes home. */
function glide(from: Element, to: Element): void {
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (!a.width || !b.width) return;
  to.animate(
    [
      {
        transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`,
      },
      { transform: "none" },
    ],
    { duration: 220, easing: OUT, pseudoElement: "::before" }
  );
}

function unfold(row: HTMLDetailsElement): void {
  for (const child of row.children) {
    if (child.tagName === "SUMMARY") continue;
    child.animate(
      [
        { opacity: 0, transform: "translateY(-6px)", clipPath: "inset(0 0 100% 0)" },
        { opacity: 1, transform: "none", clipPath: "inset(0 0 0 0)" },
      ],
      { duration: 220, easing: OUT }
    );
  }
}

export function installShellMotion(): () => void {
  const root = document.documentElement;
  let input: Input = "pointer";
  const note = (next: Input) => {
    input = next;
    root.dataset.input = next;
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Shift") note("key");
  };
  const onPointer = (event: PointerEvent) => {
    note("pointer");
    root.style.setProperty("--from-x", `${Math.round(event.clientX)}px`);
    root.style.setProperty("--from-y", `${Math.round(event.clientY)}px`);
  };
  const onToggle = (event: Event) => {
    const row = event.target;
    if (!(row instanceof HTMLDetailsElement) || !row.open) return;
    if (input === "key" || prefersReducedMotion() || !row.closest(".app-shell, .brand-shell"))
      return;
    unfold(row);
  };
  const observer = new MutationObserver((records) => {
    if (input === "key" || prefersReducedMotion()) return;
    const left = new Map<Element, Element>();
    const taken = new Map<Element, Element>();
    for (const record of records) {
      const node = record.target as Element;
      const group = node.closest(GROUPS);
      const on = group ? selectedIn(record) : null;
      if (!group || on === null) continue;
      (on ? taken : left).set(group, node);
    }
    for (const [group, to] of taken) {
      const from = left.get(group);
      if (from) glide(from, to);
    }
  });

  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onPointer, true);
  // `toggle` does not bubble; it is heard on the way down.
  document.addEventListener("toggle", onToggle, true);
  observer.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: ["aria-current", "aria-pressed", "aria-selected", "aria-checked"],
  });
  return () => {
    observer.disconnect();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onPointer, true);
    document.removeEventListener("toggle", onToggle, true);
    delete root.dataset.input;
  };
}

/** Read while a screen or a menu is being drawn: true when the last gesture was a key. */
export function openedByKey(): boolean {
  return document.documentElement.dataset.input === "key";
}
