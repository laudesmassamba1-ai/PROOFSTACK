import { ArrowRight } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { useI18n } from "../../i18n/index.js";

/** People type `monsite.com`. The scheme is ours to add, not theirs to remember. */
export function normalizeTarget(input: string): string | null {
  const value = input.trim();
  if (value.length === 0 || /\s/.test(value)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** The one field the product is about: an address, and a button that says what happens. */
export function ScanField({
  onScan,
  busy = false,
  note,
  label,
  defaultValue = "",
}: {
  onScan: (url: string) => void;
  busy?: boolean;
  note?: string;
  label?: string;
  defaultValue?: string;
}) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const id = useId();
  const [value, setValue] = useState(defaultValue);
  const [invalid, setInvalid] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const target = normalizeTarget(value);
    if (!target) {
      setInvalid(true);
      document.getElementById(id)?.focus();
      return;
    }
    onScan(target);
  };

  return (
    <form className="v2-scan" onSubmit={submit} noValidate>
      <label htmlFor={id} className="v2-scan-label">
        {label ?? (fr ? "L'adresse de votre site" : "Your site's address")}
      </label>
      <div className="v2-scan-row" data-invalid={invalid || undefined}>
        <input
          id={id}
          name="url"
          type="text"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={fr ? "votresite.com" : "yoursite.com"}
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-note`}
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(false);
          }}
        />
        <button type="submit" className="v2-btn v2-btn-primary" aria-busy={busy || undefined}>
          {busy ? (fr ? "Scan en cours" : "Scanning") : fr ? "Lancer le scan" : "Run the scan"}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
      <p id={`${id}-note`} className="v2-scan-note" role={invalid ? "alert" : undefined}>
        {invalid
          ? fr
            ? "Écrivez une adresse complète, par exemple votresite.com."
            : "Enter a full address, for example yoursite.com."
          : note}
      </p>
    </form>
  );
}
