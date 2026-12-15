import type { UiLocale } from "@proofcore/contracts/ui-locale";
import { type EmailContent, renderEmail } from "./email-layout.js";
import type { AppConfig } from "./env.js";

/**
 * Every message PROOFCORE writes, in French and in English, in one place.
 *
 * All of them answer something the person did, or protect their account. None is advertising:
 * a newsletter would need a consent the product does not collect.
 */
export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
  kind: string;
}

/** The language of an account. French until an interface language has been seen. */
export function mailLocale(value: string | null | undefined): UiLocale {
  return value === "en" ? "en" : "fr";
}

/** The language a browser asks for, or null when it does not say. */
export function headerLocale(header: string | undefined): UiLocale | null {
  const first = header?.split(",")[0]?.trim().toLowerCase();
  if (!first || first.startsWith("*")) return null;
  return /^fr(\b|[-_;])/.test(first) ? "fr" : "en";
}

type Config = Pick<AppConfig, "webOrigin" | "supportEmail">;
type Content = Omit<EmailContent, "locale" | "webOrigin" | "supportEmail">;

export function emailMessages(config: Config, locale: UiLocale) {
  const fr = locale === "fr";
  const origin = config.webOrigin.replace(/\/+$/, "");
  const page = (path: string) => `${origin}${path}`;
  const write = (kind: string, subject: string, content: Content): RenderedEmail => ({
    kind,
    subject,
    ...renderEmail({
      ...content,
      locale,
      webOrigin: origin,
      supportEmail: config.supportEmail,
    }),
  });
  const date = (value: Date | string) =>
    new Intl.DateTimeFormat(fr ? "fr-FR" : "en-GB", { dateStyle: "long", timeZone: "UTC" }).format(
      new Date(value)
    );
  const moment = (value: Date | string) =>
    `${new Intl.DateTimeFormat(fr ? "fr-FR" : "en-GB", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(new Date(value))} UTC`;
  const notYou = fr
    ? `Ce n'était pas vous ? Choisissez un nouveau mot de passe sur ${page("/forgot-password")}, puis écrivez à ${config.supportEmail}.`
    : `Was this not you? Choose a new password at ${page("/forgot-password")}, then write to ${config.supportEmail}.`;

  return {
    /** First message of an account created with an e-mail: welcome and proof of address. */
    welcomeConfirm: (name: string, url: string) =>
      write(
        "email_verify",
        fr ? "Confirmez votre adresse PROOFCORE" : "Confirm your PROOFCORE address",
        {
          heading: fr ? `Bienvenue, ${name}` : `Welcome, ${name}`,
          body: fr
            ? "Votre espace PROOFCORE est prêt. Confirmez votre adresse : vous pourrez récupérer votre compte et recevoir vos reçus.\n\nLe lien est valable 24 heures."
            : "Your PROOFCORE workspace is ready. Confirm your address so you can recover your account and receive your receipts.\n\nThe link works for 24 hours.",
          action: { label: fr ? "Confirmer mon adresse" : "Confirm my address", url },
          note: fr
            ? `Vous n'avez pas créé ce compte ? Écrivez à ${config.supportEmail}.`
            : `You did not create this account? Write to ${config.supportEmail}.`,
        }
      ),

    /** First message of an account whose address Google or GitHub already vouched for. */
    welcome: (name: string) =>
      write(
        "welcome",
        fr ? "Votre espace PROOFCORE est prêt" : "Your PROOFCORE workspace is ready",
        {
          heading: fr ? `Bienvenue, ${name}` : `Welcome, ${name}`,
          body: fr
            ? "Votre espace PROOFCORE est prêt. Donnez l'adresse de votre site : la première analyse part aussitôt."
            : "Your PROOFCORE workspace is ready. Give your site's address: the first scan starts at once.",
          action: { label: fr ? "Ouvrir mon espace" : "Open my workspace", url: page("/app") },
          note: fr
            ? `Vous n'avez pas créé ce compte ? Écrivez à ${config.supportEmail}.`
            : `You did not create this account? Write to ${config.supportEmail}.`,
        }
      ),

    confirmAddress: (url: string) =>
      write(
        "email_verify",
        fr ? "Confirmez votre adresse e-mail PROOFCORE" : "Confirm your PROOFCORE email address",
        {
          heading: fr ? "Confirmez votre adresse e-mail" : "Confirm your email address",
          body: fr
            ? "Ce lien confirme que cette adresse vous appartient. Il est valable 24 heures."
            : "This link confirms that this address is yours. It works for 24 hours.",
          action: { label: fr ? "Confirmer mon adresse" : "Confirm my address", url },
        }
      ),

    passwordReset: (url: string) =>
      write(
        "password_reset",
        fr ? "Réinitialisation de votre mot de passe PROOFCORE" : "Reset your PROOFCORE password",
        {
          heading: fr ? "Réinitialisez votre mot de passe" : "Reset your password",
          body: fr
            ? "Quelqu'un, normalement vous, a demandé un nouveau mot de passe pour ce compte.\n\nLe lien est valable une heure et ne fonctionne qu'une fois."
            : "Someone, normally you, asked for a new password for this account.\n\nThe link works for one hour, and only once.",
          action: { label: fr ? "Choisir un nouveau mot de passe" : "Choose a new password", url },
          note: fr
            ? "Vous n'avez rien demandé ? Ignorez ce message : votre mot de passe ne change pas."
            : "You did not ask for this? Ignore this message: your password does not change.",
        }
      ),

    passwordChanged: (at: Date) =>
      write(
        "password_changed",
        fr ? "Votre mot de passe PROOFCORE a changé" : "Your PROOFCORE password has changed",
        {
          heading: fr ? "Votre mot de passe a changé" : "Your password has changed",
          body: fr
            ? "Les autres appareils connectés à votre compte ont été déconnectés."
            : "The other devices signed in to your account were signed out.",
          facts: [[fr ? "Date" : "Date", moment(at)]],
          note: notYou,
        }
      ),

    newDevice: (device: string, at: Date) =>
      write(
        "new_device",
        fr ? "Nouvel appareil sur votre compte PROOFCORE" : "New device on your PROOFCORE account",
        {
          heading: fr ? "Connexion depuis un nouvel appareil" : "Sign-in from a new device",
          body: fr
            ? "Votre compte vient d'être ouvert depuis un appareil que nous n'avions jamais vu. Si c'est vous, il n'y a rien à faire."
            : "Your account was just opened from a device we had never seen. If it was you, there is nothing to do.",
          facts: [
            [fr ? "Appareil" : "Device", device.replace(" / ", fr ? " sur " : " on ")],
            [fr ? "Date" : "Date", moment(at)],
          ],
          action: {
            label: fr ? "Voir mes appareils" : "See my devices",
            url: page("/app/settings"),
          },
          note: notYou,
        }
      ),

    identityLinked: (provider: string) =>
      write(
        "identity_linked",
        fr
          ? `${provider} ouvre maintenant votre compte PROOFCORE`
          : `${provider} now opens your PROOFCORE account`,
        {
          heading: fr ? `Connexion avec ${provider} ajoutée` : `Sign-in with ${provider} added`,
          body: fr
            ? `Vous pouvez désormais ouvrir votre compte avec ${provider}. Votre mot de passe fonctionne toujours.`
            : `You can now open your account with ${provider}. Your password still works.`,
          note: notYou,
        }
      ),

    accountDeleted: () =>
      write(
        "account_deleted",
        fr ? "Votre compte PROOFCORE est supprimé" : "Your PROOFCORE account is deleted",
        {
          heading: fr ? "Votre compte est supprimé" : "Your account is deleted",
          body: fr
            ? "Votre compte et les espaces de travail dont vous étiez seul membre sont effacés. C'est définitif."
            : "Your account, and the workspaces where you were the only member, are erased. This is final.",
          note: fr
            ? `Vous n'avez pas demandé cette suppression ? Écrivez tout de suite à ${config.supportEmail}.`
            : `You did not ask for this? Write to ${config.supportEmail} at once.`,
        }
      ),

    invitation: (input: {
      inviter: string;
      inviterEmail: string;
      workspace: string;
      role: string;
    }) => {
      const roles: Record<string, [string, string]> = {
        owner: ["propriétaire", "owner"],
        admin: ["administrateur", "administrator"],
        member: ["membre", "member"],
        viewer: ["lecteur", "viewer"],
      };
      const role = roles[input.role]?.[fr ? 0 : 1] ?? input.role;
      return write(
        "workspace_invitation",
        fr
          ? `${input.inviter} vous invite à rejoindre ${input.workspace}`
          : `${input.inviter} invites you to join ${input.workspace}`,
        {
          heading: fr ? `Rejoindre ${input.workspace} ?` : `Join ${input.workspace}?`,
          body: fr
            ? `${input.inviter} (${input.inviterEmail}) vous invite dans cet espace de travail PROOFCORE.\n\nRien n'est partagé tant que vous n'avez pas accepté.`
            : `${input.inviter} (${input.inviterEmail}) invites you to this PROOFCORE workspace.\n\nNothing is shared until you accept.`,
          facts: [[fr ? "Votre rôle" : "Your role", role]],
          action: {
            label: fr ? "Répondre à l'invitation" : "Answer the invitation",
            url: page("/app"),
          },
        }
      );
    },

    runFailed: (input: {
      runId: string;
      projectId: string;
      projectName: string;
      failed: number;
      endedAt: string;
    }) =>
      write(
        "run.failed",
        fr
          ? `Échec de run · ${input.projectName} · ${input.failed} anomalie(s)`
          : `Run failed · ${input.projectName} · ${input.failed} finding(s)`,
        {
          heading: fr
            ? `${input.projectName} : le run a échoué`
            : `${input.projectName}: the run failed`,
          body: fr
            ? "Ouvrez le projet pour lire chaque constat et relancer le run."
            : "Open the project to read each finding and run it again.",
          facts: [
            [fr ? "Anomalies" : "Findings", String(input.failed)],
            [fr ? "Fin du run" : "Run ended", moment(input.endedAt)],
            ["Run", input.runId],
          ],
          action: {
            label: fr ? "Ouvrir le projet" : "Open the project",
            url: page(`/app/projects/${encodeURIComponent(input.projectId)}`),
          },
        }
      ),

    /** To the person who wrote: proof of reception, and nothing they typed. */
    supportReceived: (reference: string) =>
      write("support_received", fr ? "Nous avons reçu votre message" : "We received your message", {
        heading: fr ? "Votre message est arrivé" : "Your message has arrived",
        body: fr
          ? "Une personne le lira et vous répondra à cette adresse."
          : "A person will read it and answer at this address.",
        facts: [[fr ? "Référence" : "Reference", reference]],
        note: fr
          ? "Vous n'avez rien écrit à PROOFCORE ? Quelqu'un a saisi votre adresse par erreur. Vous pouvez ignorer ce message."
          : "You did not write to PROOFCORE? Someone typed your address by mistake. You can ignore this message.",
      }),

    supportReply: (input: { reference: string; subject: string; reply: string }) =>
      write("support_reply", `Re : ${input.subject}`, {
        heading: fr ? "Réponse à votre message" : "Answer to your message",
        body: input.reply,
        facts: [
          [fr ? "Votre message" : "Your message", input.subject],
          [fr ? "Référence" : "Reference", input.reference],
        ],
        note: fr
          ? `Pour continuer, écrivez à ${config.supportEmail} avec cette référence.`
          : `To continue, write to ${config.supportEmail} with this reference.`,
      }),

    /** To the operator. */
    supportNotice: (input: { reference: string; from: string; subject: string; body: string }) =>
      write("support", `[support] ${input.subject}`, {
        heading: input.subject,
        body: input.body,
        facts: [
          [fr ? "De" : "From", input.from],
          [fr ? "Référence" : "Reference", input.reference],
        ],
        action: { label: fr ? "Répondre" : "Answer", url: page("/app/admin") },
      }),

    receipt: (input: { number: string; invoiceId: string; test: boolean; receipt: string }) =>
      write(
        "payment_receipt",
        fr ? `Votre reçu PROOFCORE ${input.number}` : `Your PROOFCORE receipt ${input.number}`,
        {
          heading: input.test
            ? fr
              ? "Paiement de démonstration"
              : "Demonstration payment"
            : fr
              ? "Votre paiement est confirmé"
              : "Your payment is confirmed",
          body: input.test
            ? fr
              ? "Aucun argent n'a été débité. Votre offre est active pour essayer. Rien ne se renouvelle seul."
              : "No money was taken. Your plan is active so you can try it. Nothing renews by itself."
            : fr
              ? "Merci. Votre offre est active dès maintenant. Rien ne se renouvelle seul : nous vous écrivons avant la fin de la période."
              : "Thank you. Your plan is active now. Nothing renews by itself: we write to you before the period ends.",
          receipt: input.receipt,
          action: {
            label: fr ? "Voir mon reçu" : "See my receipt",
            url: page(`/app/billing/receipt/${encodeURIComponent(input.invoiceId)}`),
          },
        }
      ),

    paymentFailed: (amount: { minor: string; currency: string }) => {
      const format = new Intl.NumberFormat(fr ? "fr-FR" : "en-GB", {
        style: "currency",
        currency: amount.currency,
      });
      const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
      const value = format.format(Number(amount.minor) / 10 ** digits);
      return write(
        "payment_failed",
        fr
          ? "Votre paiement PROOFCORE n'a pas abouti"
          : "Your PROOFCORE payment did not go through",
        {
          heading: fr ? "Votre paiement n'a pas abouti" : "Your payment did not go through",
          body: fr
            ? `Le paiement de ${value} a été refusé. Votre offre n'a pas changé.\n\nVérifiez le solde ou le plafond de votre moyen de paiement, puis réessayez. Vous pouvez aussi en choisir un autre.`
            : `The payment of ${value} was declined. Your plan has not changed.\n\nCheck the balance or the limit of your payment method, then try again. You can also choose another one.`,
          action: { label: fr ? "Réessayer" : "Try again", url: page("/app/billing") },
          note: fr
            ? "Votre compte a tout de même été débité ? Répondez à ce message avec la date et le montant."
            : "Your account was charged anyway? Answer this message with the date and the amount.",
        }
      );
    },

    periodEnding: (step: "7d" | "1d" | "ended", ends: string) => {
      const ended = step === "ended";
      return write(
        `period_${step}`,
        ended
          ? fr
            ? "Votre offre PROOFCORE est terminée"
            : "Your PROOFCORE plan has ended"
          : fr
            ? `Votre offre PROOFCORE se termine le ${date(ends)}`
            : `Your PROOFCORE plan ends on ${date(ends)}`,
        {
          heading: ended
            ? fr
              ? "Votre offre est terminée"
              : "Your plan has ended"
            : fr
              ? "Votre offre se termine bientôt"
              : "Your plan ends soon",
          body: ended
            ? fr
              ? "La période payée est arrivée à son terme. Vos données restent dans votre espace, dans la limite de l'offre gratuite. Vous pouvez reprendre une offre à tout moment."
              : "The paid period is over. Your data stays in your workspace, within the limits of the free plan. You can take a plan again at any time."
            : fr
              ? `Votre période payée se termine le ${date(ends)}. Elle ne se renouvelle pas seule : sans nouveau paiement, votre espace revient à l'offre gratuite.\n\nAucun débit n'aura lieu sans vous.`
              : `Your paid period ends on ${date(ends)}. It does not renew by itself: without a new payment, your workspace goes back to the free plan.\n\nNothing will be charged without you.`,
          action: {
            label: ended
              ? fr
                ? "Reprendre une offre"
                : "Take a plan again"
              : fr
                ? "Renouveler mon offre"
                : "Renew my plan",
            url: page("/app/billing"),
          },
        }
      );
    },

    test: (at: Date) =>
      write("test", fr ? "Message de test PROOFCORE" : "PROOFCORE test message", {
        heading: fr ? "Les e-mails partent bien" : "Emails are leaving",
        body: fr
          ? "Ce message de test vient de la console d'administration. S'il est dans les indésirables, vérifiez SPF, DKIM et DMARC."
          : "This test message comes from the operations console. If it is in your spam folder, check SPF, DKIM and DMARC.",
        facts: [[fr ? "Envoyé le" : "Sent on", moment(at)]],
        action: {
          label: fr ? "Ouvrir la console" : "Open the console",
          url: page("/app/admin/emails"),
        },
      }),
  };
}

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(e|A|iOS)?\//, "Edge"],
  [/\bOPR\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\b(Firefox|FxiOS)\//, "Firefox"],
  [/\b(Chrome|CriOS)\//, "Chrome"],
  [/\bSafari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bAndroid\b/, "Android"],
  [/\bWindows\b/, "Windows"],
  [/\bMac OS X\b/, "Mac"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bLinux\b/, "Linux"],
];

/** "Chrome / Windows", without versions: an update is not a new device. Null if unknown. */
export function deviceLabel(userAgent: string | undefined): string | null {
  if (!userAgent) return null;
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  return browser && system ? `${browser} / ${system}` : null;
}
