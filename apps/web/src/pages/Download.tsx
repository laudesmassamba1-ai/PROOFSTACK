import { ChevronDown, Download as DownloadIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Band, Notice, SiteHero, SitePage, Split } from "../components/marketing/Site.js";
import { useI18n } from "../i18n/index.js";
import { apiFetch } from "../lib/api.js";

interface Asset {
  name: string;
  /** Points at this API, never at the release host: the bytes come from our domain. */
  url: string;
  size: number;
  digest: string | null;
}

interface Release {
  tag: string;
  name?: string;
  publishedAt: string;
  prerelease: boolean;
  assets: Asset[];
}

function formatSize(bytes: number, fr: boolean): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const size = (bytes / (1024 * 1024)).toLocaleString(fr ? "fr-FR" : "en-US", {
    maximumFractionDigits: bytes >= 100 * 1024 * 1024 ? 0 : 1,
  });
  return `${size}\u00a0${fr ? "Mo" : "MB"}`;
}

function detectPlatform(): System {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent.toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac")) return "macos";
  return "linux";
}

export function DownloadPage() {
  const { t, locale } = useI18n();
  const fr = locale === "fr";
  const [releases, setReleases] = useState<Release[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [mine] = useState(detectPlatform);

  // Every list and every file comes from our own API: the visitor stays on this site, the
  // file keeps our name, and a network that blocks the release host still works.
  useEffect(() => {
    let alive = true;
    apiFetch<{ releases: Release[] }>("/api/v1/releases/versions", { timeoutMs: 12_000 })
      .then((data) => {
        if (!alive) return;
        const list = Array.isArray(data.releases) ? data.releases : [];
        setReleases(list);
        setSelected(list[0]?.tag ?? null);
        setState(list.length > 0 ? "ready" : "empty");
      })
      .catch(() => {
        // A list failure must not hide a download that works: fall back to the latest
        // release, which is the same file the first entry would have offered.
        apiFetch<{ release: Release | null }>("/api/v1/releases/latest", { timeoutMs: 12_000 })
          .then((data) => {
            if (!alive) return;
            if (data.release) {
              setReleases([data.release]);
              setSelected(data.release.tag);
              setState("ready");
            } else {
              setState("error");
            }
          })
          .catch(() => {
            if (alive) setState("error");
          });
      });
    return () => {
      alive = false;
    };
  }, []);

  const release = releases.find((item) => item.tag === selected) ?? releases[0] ?? null;

  // A version from before releases described their files arrives with none, so that the
  // selector still lists it. Choosing it asks for that version by name — one small call,
  // made when it is chosen rather than eight of them for every visitor.
  useEffect(() => {
    if (selected === null) return;
    const known = releases.find((item) => item.tag === selected);
    if (!known || known.assets.length > 0) return;
    let alive = true;
    apiFetch<{ release: Release | null }>(
      `/api/v1/releases/latest?version=${encodeURIComponent(selected)}`,
      { timeoutMs: 12_000 }
    )
      .then((data) => {
        if (!alive || !data.release) return;
        const loaded = data.release;
        setReleases((current) => current.map((item) => (item.tag === loaded.tag ? loaded : item)));
      })
      .catch(() => {
        // The card then shows what it knows: the version exists, its files do not answer.
        // Inventing a link here would be worse than an empty column.
      });
    return () => {
      alive = false;
    };
  }, [selected, releases]);

  // The desktop app and the command line ship from one tag: the file name tells them apart.
  const platforms = useMemo(() => {
    const find = (pattern: RegExp) =>
      (release?.assets ?? []).find((asset) => pattern.test(asset.name)) ?? null;
    const app = fr ? "Application" : "App";
    const cli = fr ? "CLI, sans Node" : "CLI, no Node";
    return {
      windows: [
        { label: app, asset: find(/^PROOFCORE-.*\.exe$/) },
        { label: cli, asset: find(/setup-win-x64\.exe$/i) },
      ],
      macos: [
        { label: app, asset: find(/^PROOFCORE-.*\.dmg$/) ?? find(/^PROOFCORE-.*\.zip$/) },
        { label: `${cli}, Apple Silicon`, asset: find(/installer-darwin-arm64\.run$/i) },
        { label: `${cli}, Intel`, asset: find(/installer-darwin-x64\.run$/i) },
      ],
      linux: [
        { label: `${app} (AppImage)`, asset: find(/^PROOFCORE-.*\.AppImage$/) },
        { label: `${app} (Debian)`, asset: find(/^PROOFCORE-.*\.deb$/) },
        { label: cli, asset: find(/installer-linux-x64\.run$/i) },
      ],
    };
  }, [release, fr]);

  const main = platforms[mine].find((file) => file.asset)?.asset ?? null;
  const day = (value: string) =>
    new Intl.DateTimeFormat(fr ? "fr-FR" : "en-GB", { dateStyle: "long" }).format(new Date(value));

  return (
    <SitePage>
      <SiteHero
        compact
        title={fr ? "PROOFCORE sur votre machine" : "PROOFCORE on your machine"}
        lede={
          fr
            ? "Les mêmes contrôles, avec un navigateur, un terminal et un assistant qui travaille sur vos fichiers."
            : "The same checks, with a browser, a terminal and an assistant that works on your files."
        }
      >
        <div className="st-actions">
          {main ? (
            <a href={main.url} download={main.name} className="v2-btn v2-btn-primary">
              <DownloadIcon size={18} aria-hidden="true" />
              {fr ? `Télécharger pour ${NAMES[mine]}` : `Download for ${NAMES[mine]}`}
            </a>
          ) : null}
          <a href="#cli" className="v2-link">
            {fr ? "Installer la ligne de commande" : "Install the command line"}
          </a>
        </div>
        <p className="st-foot-note" aria-live="polite">
          {state === "loading"
            ? fr
              ? "Recherche de la dernière version…"
              : "Looking for the latest version…"
            : release && main
              ? `${release.tag}${release.publishedAt ? `, ${day(release.publishedAt)}` : ""}, ${formatSize(main.size, fr)}`
              : null}
        </p>
      </SiteHero>

      <Band tone="paper" className="st-chapters">
        {state === "empty" || state === "error" ? (
          <Notice error={state === "error"}>
            {state === "error"
              ? fr
                ? "La liste des versions ne répond pas. Réessayez dans une minute, ou installez la ligne de commande ci-dessous."
                : "The list of versions is not answering. Try again in a minute, or install the command line below."
              : t("download.fallback")}
          </Notice>
        ) : (
          <Split
            title={fr ? "Choisir son système" : "Choose your system"}
            lede={
              releases.length > 1 ? (
                <label className="st-version">
                  <span>Version</span>
                  <span>
                    <select
                      value={selected ?? ""}
                      onChange={(event) => setSelected(event.target.value)}
                    >
                      {releases.map((item, index) => (
                        <option key={item.tag} value={item.tag}>
                          {item.tag}
                          {index === 0 ? (fr ? " (dernière)" : " (latest)") : ""}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={18} aria-hidden="true" />
                  </span>
                </label>
              ) : undefined
            }
          >
            {release !== null && state === "ready" && release.assets.length === 0 ? (
              <Notice error>
                {fr
                  ? `Les fichiers de ${release.tag} ne répondent pas pour l'instant. Réessayez dans une minute, ou choisissez la dernière version.`
                  : `The files for ${release.tag} are not answering right now. Try again in a minute, or choose the latest version.`}
              </Notice>
            ) : null}
            <ul className="st-systems" aria-busy={state === "loading" || undefined}>
              {SYSTEMS.map((system) => (
                <li key={system}>
                  <div>
                    <h3 className="v2-heading">{NAMES[system]}</h3>
                    <p>{SYSTEM_NOTE[system][locale]}</p>
                  </div>
                  <ul>
                    {platforms[system].map((file) => (
                      <FileLine
                        key={file.label}
                        label={file.label}
                        asset={file.asset}
                        fr={fr}
                        loading={state === "loading"}
                      />
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </Split>
        )}
        <div id="cli">
          <Split
            title={t("download.cli.title")}
            lede={
              fr
                ? "Pour les serveurs et l'intégration continue. Il faut Node 22 ou plus récent."
                : "For servers and continuous integration. You need Node 22 or newer."
            }
          >
            <pre className="st-code">
              <code>{"npm i -g proofcore\nproofcore doctor"}</code>
            </pre>
            <p className="st-code-note">{fr ? "Déjà installée ?" : "Already installed?"}</p>
            <pre className="st-code">
              <code>proofcore update --yes</code>
            </pre>
            <Link to="/docs" className="v2-link">
              {fr ? "Lire la documentation" : "Read the documentation"}
            </Link>
          </Split>
        </div>
      </Band>
    </SitePage>
  );
}

const SYSTEMS = ["windows", "macos", "linux"] as const;
type System = (typeof SYSTEMS)[number];
const NAMES: Record<System, string> = { windows: "Windows", macos: "macOS", linux: "Linux" };
const SYSTEM_NOTE: Record<System, { fr: string; en: string }> = {
  windows: {
    fr: "S'installe pour votre compte, sans droits d'administrateur. Se met à jour toute seule.",
    en: "Installs for your account, with no administrator rights. Updates itself.",
  },
  macos: {
    fr: "Application pour Apple Silicon, non signée : au premier lancement, clic droit puis Ouvrir.",
    en: "App for Apple Silicon, not signed: the first time, right-click and choose Open.",
  },
  linux: {
    fr: "AppImage ou paquet Debian. Rendez l'AppImage exécutable avec chmod +x.",
    en: "AppImage or Debian package. Make the AppImage executable with chmod +x.",
  },
};

/** One file, saved from our own domain by the browser itself: nothing here plays the part. */
function FileLine({
  label,
  asset,
  fr,
  loading,
}: {
  label: string;
  asset: Asset | null;
  fr: boolean;
  loading: boolean;
}) {
  if (!asset) {
    return (
      <li>
        <span>{label}</span>
        <span>{loading ? "…" : fr ? "pas dans cette version" : "not in this version"}</span>
      </li>
    );
  }
  return (
    <li>
      <a href={asset.url} download={asset.name} title={asset.name}>
        <span>{label}</span>
        <span>
          {formatSize(asset.size, fr)}
          <DownloadIcon size={18} aria-hidden="true" />
        </span>
      </a>
    </li>
  );
}
