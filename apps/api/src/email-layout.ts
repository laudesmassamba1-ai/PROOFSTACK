import type { UiLocale } from "@proofcore/contracts/ui-locale";

/**
 * The one layout every PROOFCORE e-mail uses.
 *
 * Tables and inline styles, because Outlook draws with Word and Gmail drops what it does not
 * know. No web font, no script, no remote file but the logo, and the message reads the same
 * with images blocked. The colours are the site's: proof paper, ink, one red for the action.
 */
const PAPER = "#eef0ec";
const SURFACE = "#ffffff";
const INK = "#0b0b0b";
const SIGNAL = "#b3120f";
const META = "#5f645d";
const RULE = "#d8dcd6";
const FONT = "'Instrument Sans',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export interface EmailContent {
  locale: UiLocale;
  /** Public address of the site: the logo and the footer links start here. */
  webOrigin: string;
  supportEmail: string;
  heading: string;
  /** Plain text. An empty line starts a new paragraph. */
  body: string;
  /** Short facts, one per line: a device, a date, a reference. */
  facts?: [label: string, value: string][];
  /** A till receipt, already laid out in columns. */
  receipt?: string;
  action?: { label: string; url: string };
  /** What to do when the message is not expected. */
  note?: string;
}

export function renderEmail(input: EmailContent): { text: string; html: string } {
  const fr = input.locale === "fr";
  const site = input.webOrigin.replace(/\/+$/, "");
  const paragraphs = input.body
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  const copy = fr
    ? {
        link: "Le bouton ne s'ouvre pas ? Copiez cette adresse :",
        help: "Une question ? Écrivez à",
        why: "Ce message concerne votre compte ou votre demande. Ce n'est pas une publicité.",
        brand: "PROOFCORE, une marque de KICHUB",
        privacy: "Confidentialité",
      }
    : {
        link: "The button does not open? Copy this address:",
        help: "A question? Write to",
        why: "This message is about your account or your request. It is not advertising.",
        brand: "PROOFCORE, a KICHUB brand",
        privacy: "Privacy",
      };

  const text = [
    "PROOFCORE",
    "",
    input.heading,
    ...paragraphs.flatMap((part) => ["", part]),
    ...(input.facts?.length
      ? ["", ...input.facts.map(([label, value]) => `${label} : ${value}`)]
      : []),
    ...(input.receipt ? ["", input.receipt] : []),
    ...(input.action ? ["", `${input.action.label} :`, input.action.url] : []),
    ...(input.note ? ["", input.note] : []),
    "",
    "--",
    `${copy.help} ${input.supportEmail}`,
    copy.why,
    copy.brand,
    site,
  ].join("\n");

  const row = (content: string, top: number) =>
    `<tr><td style="padding:${top}px 32px 0;font-family:${FONT}" class="pad">${content}</td></tr>`;
  const small = `font-size:13px;line-height:20px;color:${META}`;
  const link = `color:${META};text-decoration:underline`;

  const html = `<!DOCTYPE html>
<html lang="${input.locale}">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(input.heading)}</title>
<style>
@media (max-width:480px){.pad{padding-left:20px!important;padding-right:20px!important}.btn a{display:block!important;text-align:center!important}.btn table{width:100%!important}}
</style>
</head>
<body style="margin:0;padding:0;background-color:${PAPER};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${PAPER}">${escapeHtml((paragraphs[0] ?? input.heading).slice(0, 140))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAPER}">
<tr><td align="center" style="padding:32px 12px">
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${SURFACE}" style="max-width:560px;background-color:${SURFACE};border:1px solid ${RULE}">
<tr><td style="padding:24px 32px;border-bottom:1px solid ${RULE}" class="pad">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="padding-right:12px"><img src="${escapeHtml(site)}/icon-192.png" width="32" height="32" alt="" style="display:block;border:0"></td>
<td style="font-family:${FONT};font-size:16px;line-height:20px;font-weight:700;color:${INK}">PROOFCORE</td>
</tr></table>
</td></tr>
${row(`<h1 style="margin:0;font-size:24px;line-height:31px;font-weight:700;color:${INK}">${escapeHtml(input.heading)}</h1>`, 32)}
${paragraphs
  .map((part) =>
    row(
      `<p style="margin:0;font-size:16px;line-height:25px;color:${INK}">${escapeHtml(part).replaceAll("\n", "<br>")}</p>`,
      16
    )
  )
  .join("\n")}
${
  input.facts?.length
    ? row(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${RULE}">${input.facts
          .map(
            ([label, value]) =>
              `<tr><td valign="top" style="padding:10px 16px 10px 0;border-bottom:1px solid ${RULE};font-family:${FONT};font-size:14px;line-height:20px;color:${META}">${escapeHtml(label)}</td><td valign="top" style="padding:10px 0;border-bottom:1px solid ${RULE};font-family:${FONT};font-size:14px;line-height:20px;color:${INK};word-break:break-word">${escapeHtml(value)}</td></tr>`
          )
          .join("")}</table>`,
        20
      )
    : ""
}
${
  input.receipt
    ? row(
        `<pre style="margin:0;padding:18px 12px;background-color:${PAPER};color:${INK};overflow:auto;font-family:'Courier New',Courier,monospace;font-size:12px;line-height:18px;white-space:pre">${escapeHtml(input.receipt)}</pre>`,
        20
      )
    : ""
}
${
  input.action
    ? `<tr><td style="padding:28px 32px 0" class="pad btn"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${SIGNAL}" style="background-color:${SIGNAL};padding:14px 24px"><a href="${escapeHtml(input.action.url)}" style="display:inline-block;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none">${escapeHtml(input.action.label)}</a></td></tr></table></td></tr>
${row(`<p style="margin:0;${small}">${copy.link}<br><a href="${escapeHtml(input.action.url)}" style="${link};word-break:break-all">${escapeHtml(input.action.url)}</a></p>`, 18)}`
    : ""
}
${input.note ? row(`<p style="margin:0;font-size:14px;line-height:22px;color:${META}">${escapeHtml(input.note).replaceAll("\n", "<br>")}</p>`, 20) : ""}
<tr><td style="padding:0;font-size:0;line-height:32px" height="32">&nbsp;</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
<tr><td style="padding:20px 32px 0;font-family:${FONT};${small}" class="pad">${copy.help} <a href="mailto:${escapeHtml(input.supportEmail)}" style="${link}">${escapeHtml(input.supportEmail)}</a><br>${copy.why}<br>${copy.brand} &middot; <a href="${escapeHtml(site)}" style="${link}">${escapeHtml(site.replace(/^https?:\/\//, ""))}</a> &middot; <a href="${escapeHtml(site)}/legal/privacy" style="${link}">${copy.privacy}</a></td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  return { text, html };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
