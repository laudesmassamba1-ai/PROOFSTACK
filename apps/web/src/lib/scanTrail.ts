/**
 * Le parcours d'un scan de site : ce que le serveur a fait, dans l'ordre où il l'a fait.
 *
 * Chaque entrée vient d'un événement du flux. Rien n'est deviné ici : une étape que le
 * serveur n'a pas annoncée n'apparaît pas, et une image n'appartient qu'à l'entrée dont
 * elle porte la clé.
 */

export interface TrailEntry {
  key: string;
  kind: "login" | "page" | "measure";
  status: "running" | "done" | "failed";
  label: string;
  labelEn: string;
  /** Origin and path of the page, as sent by the server: never a query string. */
  url?: string;
  title?: string;
  httpStatus?: number;
  /** For a page: its rank, and how many pages were known at that moment. */
  index?: number;
  known?: number;
  done?: number;
  total?: number;
}

/**
 * Add an event to the trail, or update the entry it belongs to.
 *
 * The browser does one thing at a time: a new running entry ends the one before it. The
 * checks are the exception, because they run while the pictures are taken.
 */
export function addToTrail(trail: TrailEntry[], event: TrailEntry): TrailEntry[] {
  const takesOver =
    event.kind !== "measure" && (event.status === "running" || event.kind === "login");
  const settled = takesOver
    ? trail.map((entry) =>
        entry.status === "running" && entry.kind !== "measure" && entry.key !== event.key
          ? { ...entry, status: "done" as const }
          : entry
      )
    : trail;
  const at = settled.findIndex((entry) => entry.key === event.key);
  if (at === -1) return [...settled, event];
  return settled.map((entry, position) => (position === at ? { ...entry, ...event } : entry));
}

/** The picture of an entry has arrived: the browser is done with it. */
export function pictureTaken(trail: TrailEntry[], key: string): TrailEntry[] {
  return trail.map((entry) =>
    entry.key === key && entry.status === "running" ? { ...entry, status: "done" as const } : entry
  );
}

/** Nothing runs once the answer is there; what was running when it failed has failed. */
export function closeTrail(trail: TrailEntry[], failed: boolean): TrailEntry[] {
  return trail.map((entry) =>
    entry.status === "running" ? { ...entry, status: failed ? "failed" : "done" } : entry
  );
}

/**
 * "Page 3 of 7": the page the browser is on, and the pages known so far.
 * `null` before the first page is read.
 */
export function pagePosition(trail: TrailEntry[]): { at: number; known: number } | null {
  const pages = trail.filter((entry) => entry.index !== undefined);
  const last = pages.at(-1);
  if (last?.index === undefined) return null;
  const now = pages.find((entry) => entry.status === "running") ?? last;
  return { at: now.index ?? last.index, known: Math.max(last.known ?? 0, last.index) };
}
