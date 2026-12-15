/** What a person typed in the search field, read as an intention before a filter. */

const ADDRESS = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i;
const LOCAL = /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?([/?#]\S*)?$/i;

/** A web address, completed, or null when the text is anything else. */
export function addressIn(text: string): string | null {
  const value = text.trim();
  if (LOCAL.test(value)) return /^https?:/i.test(value) ? value : `http://${value}`;
  if (!ADDRESS.test(value)) return null;
  return /^https?:/i.test(value) ? value : `https://${value}`;
}

/** Lower case, without accents: « reglages » finds « Réglages ». */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
