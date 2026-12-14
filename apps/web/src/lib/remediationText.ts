/**
 * The words the remediation screens use.
 *
 * Shared by the finding panel and the remediation queue so a status never reads
 * "applied" in one place and "appliquée" in the other.
 */

export interface BilingualLabel {
  fr: string;
  en: string;
}

export const REMEDIATION_STATUS_LABEL: Record<string, BilingualLabel> = {
  proposed: { fr: "À faire", en: "To do" },
  approved: { fr: "Prévue", en: "Planned" },
  applied: { fr: "Faite, à vérifier", en: "Done, to verify" },
  verified: { fr: "Confirmée par un scan", en: "Confirmed by a scan" },
  failed: { fr: "Toujours en échec", en: "Still failing" },
  dismissed: { fr: "Écartée", en: "Dismissed" },
};

export const REMEDIATION_OUTCOME_LABEL: Record<string, BilingualLabel> = {
  verified: { fr: "Confirmée", en: "Confirmed" },
  still_failing: { fr: "toujours en échec", en: "still failing" },
  inconclusive: { fr: "non concluant", en: "inconclusive" },
};

/** The order a queue should read in: what needs a decision first, then what is done. */
export const REMEDIATION_STATUS_ORDER = [
  "proposed",
  "approved",
  "applied",
  "failed",
  "verified",
  "dismissed",
] as const;
