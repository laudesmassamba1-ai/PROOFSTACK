import type { ApiError } from "./api.js";

/** What `POST /api/account/verify-email/request` answers. */
export interface ConfirmationAnswer {
  alreadyVerified: boolean;
  delivered: boolean | null;
  /** The message waits in the queue and leaves by itself; absent on an older API. */
  willRetry?: boolean;
}

export type ConfirmationState =
  | "idle"
  | "sending"
  | "confirmed"
  | "sent"
  | "queued"
  | "failed"
  | "limited";

/** A link is announced as sent only when the mail server took it. */
export function answerState(answer: ConfirmationAnswer): ConfirmationState {
  if (answer.alreadyVerified) return "confirmed";
  if (answer.delivered) return "sent";
  return answer.willRetry ? "queued" : "failed";
}

export function refusalState(error: unknown): ConfirmationState {
  return (error as Partial<ApiError> | null)?.code === "too_many_attempts" ? "limited" : "failed";
}

export function confirmationText(state: ConfirmationState, email: string, fr: boolean): string {
  switch (state) {
    case "sent":
      return fr
        ? `Lien envoyé à ${email}. Il est valable 24 heures. Rien reçu ? Regardez dans les indésirables.`
        : `Link sent to ${email}. It works for 24 hours. Nothing there? Check your spam folder.`;
    case "queued":
      return fr
        ? `Le lien part vers ${email} dans quelques minutes. Il est valable 24 heures.`
        : `The link will leave for ${email} in a few minutes. It works for 24 hours.`;
    case "failed":
      return fr
        ? "Le lien n'est pas parti. Réessayez dans quelques minutes, ou écrivez à l'assistance."
        : "The link was not sent. Try again in a few minutes, or write to support.";
    case "limited":
      return fr
        ? "Vous avez demandé plusieurs liens. Utilisez le dernier reçu, ou réessayez dans une heure."
        : "You asked for several links. Use the last one you received, or try again in an hour.";
    default:
      return fr
        ? "Sans confirmation, la connexion avec Google ou GitHub est refusée pour ce compte."
        : "Until you confirm it, signing in with Google or GitHub is refused for this account.";
  }
}
