/**
 * Who runs PROOFCORE. The only place these facts are written: the legal pages, the
 * e-mails and the live-payment gate all read it.
 *
 * `null` means "not given yet". A page then shows the blank, and nothing guesses.
 * Filling this file in is the whole procedure when the company is registered; see
 * docs/launch/KICHUB-JURIDIQUE.md. These facts are public by law once selling starts.
 */
export interface Operator {
  readonly tradeName: string;
  readonly founders: number;
  /** `in_formation` until the registration number exists. */
  readonly status: "in_formation" | "registered";
  /** Company name, legal form and share capital, as registered. */
  readonly legalName: string | null;
  readonly legalForm: string | null;
  readonly registrationNumber: string | null;
  /** The person who answers for the service. Before registration, they commit personally. */
  readonly responsiblePerson: string | null;
  readonly address: string | null;
  readonly country: string | null;
  readonly contactEmail: string;
  /** Where the publisher presents itself. Shown as text: see `websiteLive`. */
  readonly website: string;
  /** Link it only once KICHUB owns the domain: until then anybody could buy it and answer. */
  readonly websiteLive: boolean;
  /**
   * The three partners' decision to sell. Publishing who runs the service must not open
   * payments by itself: a free opening also needs a name and an address.
   */
  readonly salesOpen: boolean;
}

export const OPERATOR: Operator = {
  tradeName: "KICHUB",
  founders: 3,
  status: "in_formation",
  legalName: null,
  legalForm: null,
  registrationNumber: null,
  responsiblePerson: "Laudes MASSAMBA",
  address: "Lot 456, Kpondehou",
  country: "Bénin",
  contactEmail: "support@proofcore.online",
  website: "kichub.com",
  websiteLive: false,
  salesOpen: true,
};

/** Version of the sales terms a buyer accepts. Change it whenever their meaning changes. */
export const SALES_TERMS_VERSION = "2026-12-15";

export type OperatorFact =
  | "responsiblePerson"
  | "address"
  | "country"
  | "legalName"
  | "legalForm"
  | "registrationNumber";

/**
 * What a buyer must be able to read before paying real money: a person or a company, an
 * address, a country. A company that says it is registered must also give its number.
 */
export function missingSellerFacts(operator: Operator): OperatorFact[] {
  const needed: OperatorFact[] = ["responsiblePerson", "address", "country"];
  if (operator.status === "registered") {
    needed.push("legalName", "legalForm", "registrationNumber");
  }
  return needed.filter((fact) => !operator[fact]?.trim());
}

/** Real money may be asked for: the decision is taken and the seller can be identified. */
export function mayTakeMoney(operator: Operator): boolean {
  return operator.salesOpen && missingSellerFacts(operator).length === 0;
}
