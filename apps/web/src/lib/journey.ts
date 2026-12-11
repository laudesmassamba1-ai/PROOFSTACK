/**
 * The guided journey — what a person has actually done, and the one thing to do next.
 *
 * The workspace used to hand a brand-new account a wall: four KPI cards at zero, six
 * module cards marked "not tested", four competing entry points, a dock of sixteen tiles.
 * Every one of those is honest, and together they are unusable, because a person who has
 * just arrived cannot tell which of the nineteen things is the one that matters.
 *
 * This module answers exactly one question, from facts: *where is this person, and what is
 * the single next step?* It is pure on purpose. A component can be wrong about layout;
 * this must not be wrong about what someone has or has not done, because the whole screen
 * is built on its answer.
 *
 * ## The four decisions behind it, and where they come from
 *
 * **1. Progress starts at 25 %, not 0 %.** Nunes and Drèze (2006) gave car-wash customers
 * either an 8-stamp card or a 10-stamp card with two stamps already filled — the same
 * eight washes remaining. The pre-filled group completed at 34 % against 19 %. Creating an
 * account *is* a real step, so it is counted as one: the bar opens at 1 of 4 instead of
 * empty. This is not decoration, it is the difference between "I have started" and "I have
 * not begun".
 *
 * **2. Only the current step is expanded.** Nielsen's progressive disclosure: show the
 * few things that matter now, defer the rest until asked. Four expanded steps is a plan;
 * one expanded step and three lines is a next action.
 *
 * **3. The next step is one small action with a prompt at the right moment.** Fogg's
 * B=MAP: behaviour happens when motivation, ability and a prompt converge. Motivation is
 * the person's own (they signed up to find out what breaks). Ability is raised by linking
 * straight at the screen that does it, with no configuration in between. The prompt is
 * this rail, and it fires only while something is genuinely incomplete.
 *
 * **4. Completion is earned, never manufactured.** Zeigarnik's open loop pulls people back
 * to unfinished tasks — which is exactly why it must not be faked. Every step here is
 * marked done only by a fact the server reports. There is no streak to lose, no timer, no
 * invented scarcity. An open loop that corresponds to nothing real is the manipulative
 * version of this mechanism, and it is the one thing this file refuses to do.
 *
 * The rail disappears entirely once the journey is complete: a guide that keeps talking
 * after you have arrived is not a guide, it is a nag.
 */

/** The facts the journey is derived from. Every one comes from the server. */
export interface JourneyFacts {
  /** Projects that exist in this workspace. */
  projectCount: number;
  /** Runs the CLI or CI has uploaded. */
  runCount: number;
  /** Page scans recorded for this workspace. */
  scanCount: number;
  /** Whether the workspace holds a paid entitlement. */
  entitled: boolean;
}

export type JourneyStepId = "account" | "scan" | "project" | "run";

export interface JourneyStep {
  id: JourneyStepId;
  /** Ordinal shown in the rail: 01, 02… */
  index: number;
  done: boolean;
  /** Where the step is done. Always a real screen, never a configuration file. */
  to: string;
  /** What the step proves once it is done — the competence signal, not a badge. */
  proof: { fr: string; en: string };
}

export interface Journey {
  steps: JourneyStep[];
  /** Steps completed, including the endowed first one. */
  done: number;
  total: number;
  /** 0–100, already endowed: a fresh account reads 25, never 0. */
  percent: number;
  /** The one step to do now, or null when the journey is complete. */
  next: JourneyStep | null;
  /** True when nothing is left to do: the rail must not render. */
  complete: boolean;
}

/**
 * The four steps, in the order a person actually meets them.
 *
 * The order is not arbitrary. A scan needs nothing but an address, so it comes before the
 * project: asking someone to configure a project before they have seen a single result is
 * asking them to invest before they have received anything. Reciprocity first — the free
 * scan gives value, and the project is what you do once you want to keep it.
 */
const STEPS: { id: JourneyStepId; to: string; proof: { fr: string; en: string } }[] = [
  {
    id: "account",
    to: "/app",
    proof: {
      fr: "Votre espace existe et il est à vous.",
      en: "Your workspace exists and it is yours.",
    },
  },
  {
    id: "scan",
    to: "/app/start",
    proof: {
      fr: "Une adresse analysée : vous savez ce qui casse.",
      en: "One address analysed: you know what breaks.",
    },
  },
  {
    id: "project",
    to: "/app/projects",
    proof: {
      fr: "Un projet suivi : l'historique reste attaché à ce site.",
      en: "One tracked project: history stays attached to that site.",
    },
  },
  {
    id: "run",
    to: "/app/cli",
    proof: {
      fr: "Une exécution complète : les six contrôles ont tourné.",
      en: "One full run: all six checks have run.",
    },
  },
];

/**
 * Derive the journey from facts.
 *
 * The account step is always done — the person is signed in and looking at the screen, so
 * claiming otherwise would be a lie in the other direction. The rest are read from counts,
 * never from a local flag: a browser that remembers "step seen" is not evidence that the
 * step happened.
 */
export function deriveJourney(facts: JourneyFacts): Journey {
  const doneById: Record<JourneyStepId, boolean> = {
    account: true,
    scan: facts.scanCount > 0,
    project: facts.projectCount > 0,
    run: facts.runCount > 0,
  };

  const steps: JourneyStep[] = STEPS.map((step, position) => ({
    id: step.id,
    index: position + 1,
    done: doneById[step.id],
    to: step.to,
    proof: step.proof,
  }));

  const done = steps.filter((step) => step.done).length;
  const total = steps.length;
  // Rounded down so the bar never claims a step that is not finished. 1/4 is 25, and
  // 3/4 is 75 — never 76 because of a rounding artefact.
  const percent = Math.floor((done / total) * 100);
  const next = steps.find((step) => !step.done) ?? null;

  return { steps, done, total, percent, next, complete: next === null };
}

/**
 * The single sentence that says why the next step is worth doing.
 *
 * Kept next to the derivation so the copy cannot drift from the state: a step that is
 * already done never gets a "do this" sentence, and a complete journey never gets one at
 * all. Returns null rather than an empty string, so a caller that forgets to check
 * `complete` renders nothing instead of a blank line.
 */
export function nextStepReason(step: JourneyStep | null, fr: boolean): string | null {
  if (!step) return null;
  switch (step.id) {
    case "scan":
      return fr
        ? "Une adresse suffit. Aucun projet à créer, rien à installer : le résultat arrive expliqué, en une trentaine de secondes."
        : "One address is enough. No project to create, nothing to install: the result arrives explained, in about thirty seconds.";
    case "project":
      return fr
        ? "Un projet garde l'historique de ce site : vous comparez deux analyses au lieu de repartir de zéro."
        : "A project keeps this site's history: you compare two analyses instead of starting over.";
    case "run":
      return fr
        ? "La CLI fait tourner les six contrôles sur votre machine ou dans votre CI, et n'envoie que ce que vous décidez."
        : "The CLI runs all six checks on your machine or in your CI, and uploads only what you decide.";
    default:
      return null;
  }
}
