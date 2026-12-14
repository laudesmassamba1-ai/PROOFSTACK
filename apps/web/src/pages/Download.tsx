import { Download as DownloadIcon, Monitor, Package, Terminal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { InstallSwitch } from "../components/app/InstallSwitch.js";
import { TechText } from "../components/brand/TechText.js";
import { useI18n } from "../i18n/index.js";
import { Section, SectionHeading } from "../layouts/BrandLayout.js";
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

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

/** The desktop app and the command line ship from one tag: this is what tells them apart. */
function pick(assets: Asset[], desktop: RegExp, cli?: RegExp, bare?: RegExp) {
  const first = (pattern: RegExp) => assets.find((asset) => pattern.test(asset.name)) ?? null;
  return { desktop: first(desktop), cli: cli ? first(cli) : null, bare: bare ? first(bare) : null };
}

function detectPlatform(): "windows" | "macos" | "linux" {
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
  const version = release?.tag?.replace(/^v/, "") ?? null;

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

  const platforms = useMemo(() => {
    const assets = release?.assets ?? [];
    return {
      windows: pick(
        assets,
        /^PROOFCORE-.*\.exe$/i,
        /setup-win-x64\.exe$/i,
        /^proofcore-win-x64\.exe$/i
      ),
      macos: pick(
        assets,
        /^PROOFCORE-.*\.(dmg|zip)$/i,
        /installer-darwin-arm64\.run$/i,
        /^proofcore-darwin-arm64$/i
      ),
      linux: pick(
        assets,
        /^PROOFCORE-.*\.(AppImage|deb)$/i,
        /installer-linux-x64\.run$/i,
        /^proofcore-linux-x64$/i
      ),
    };
  }, [release]);

  return (
    <Section>
      <SectionHeading
        as="h1"
        /* The wordmark as an instrument sits between the heading and the file list:
           the product inspects software, so the mark inspecting itself belongs on the
           page whose whole job is handing over the inspected thing. Guides show what
           the engine reports for every page it reads — baseline, x-height, cap height. */
        title={t("download.title")}
        tech={
          <div className="tech-band" aria-hidden="true">
            <TechText
              text="PROOFCORE"
              fontFamily='"Archivo", ui-sans-serif, system-ui, sans-serif'
              fontWeight={780}
              fontSize={150}
              letterSpacing={-0.04}
              align="center"
              reach={180}
              dashLength={4}
              dashGap={2}
              strokeWidth={1.4}
              specks={12}
              intro="metrics"
              introDuration={1.6}
              guides
              className="h-[190px] w-full"
            />
          </div>
        }
        lede={
          fr
            ? "L'application de bureau pour Windows, macOS et Linux, avec le navigateur intégré, le terminal et les outils de l'assistant. Le fichier se télécharge depuis ce site."
            : "The desktop app for Windows, macOS and Linux, with the embedded browser, terminal and assistant tools. The file downloads from this site."
        }
      />

      <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[0.8rem] text-ink/40">{fr ? "Version" : "Version"}</p>
          {releases.length > 1 ? (
            <label className="relative mt-1 block">
              <span className="sr-only">{fr ? "Choisir une version" : "Choose a version"}</span>
              <select
                value={selected ?? ""}
                onChange={(event) => setSelected(event.target.value)}
                className="brand-select"
              >
                {releases.map((item, index) => (
                  <option key={item.tag} value={item.tag}>
                    {item.tag}
                    {index === 0 ? (fr ? " — dernière" : " — latest") : ""}
                    {item.publishedAt ? ` · ${item.publishedAt.slice(0, 10)}` : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="mt-1 font-mono text-[0.92rem] text-ink/72">
              {version ? `v${version}` : state === "loading" ? "…" : "—"}
            </p>
          )}
        </div>
        {release?.publishedAt ? (
          <p className="font-mono text-[0.75rem] text-ink/40">
            {fr ? "publiée le " : "published "}
            {release.publishedAt.slice(0, 10)}
            {release.prerelease ? (fr ? " · préversion" : " · pre-release") : ""}
          </p>
        ) : null}
      </div>

      {release !== null && state === "ready" && release.assets.length === 0 ? (
        <p className="mt-4 text-[0.82rem] leading-relaxed text-ink/46">
          {fr
            ? `Les fichiers de ${release.tag} n'ont pas pu être lus à l'instant — l'hôte de publication limite les appels anonymes. Réessayez dans une minute, ou choisissez la dernière version.`
            : `The files for ${release.tag} could not be read just now — the release host throttles anonymous calls. Try again in a minute, or choose the latest version.`}
        </p>
      ) : null}

      {/* Un registre de plateformes, pas trois cartes identiques : chaque
          ligne porte un système, son format et son installateur. */}
      <div className="mt-6 border-t border-line/8">
        <DownloadCard
          icon={Monitor}
          title="Windows"
          subtitle={fr ? "Installateur — aucun prérequis" : "Installer — no prerequisites"}
          asset={platforms.windows.desktop}
          cli={platforms.windows.cli}
          bare={platforms.windows.bare}
          highlighted={mine === "windows"}
          loading={state === "loading"}
          cta={t("download.cta")}
          note={
            fr
              ? "Installe pour l'utilisateur courant, sans élévation. Se met à jour toute seule."
              : "Installs for the current user, no elevation. Updates itself."
          }
          fr={fr}
        />
        <DownloadCard
          icon={Package}
          title="macOS"
          subtitle={fr ? "Image disque (.dmg)" : "Disk image (.dmg)"}
          asset={platforms.macos.desktop}
          cli={platforms.macos.cli}
          bare={platforms.macos.bare}
          highlighted={mine === "macos"}
          loading={state === "loading"}
          cta={t("download.cta")}
          note={
            fr
              ? "Apple Silicon et Intel. Une image non signée demande un clic droit → Ouvrir au premier lancement."
              : "Apple Silicon and Intel. An unsigned image needs right-click → Open the first time."
          }
          fr={fr}
        />
        <DownloadCard
          icon={Package}
          title="Linux"
          subtitle={fr ? "AppImage ou paquet Debian" : "AppImage or Debian package"}
          asset={platforms.linux.desktop}
          cli={platforms.linux.cli}
          bare={platforms.linux.bare}
          highlighted={mine === "linux"}
          loading={state === "loading"}
          cta={t("download.cta")}
          note={
            fr
              ? "chmod +x pour l'AppImage, dpkg -i pour le .deb. Se met à jour toute seule."
              : "chmod +x for the AppImage, dpkg -i for the .deb. Updates itself."
          }
          fr={fr}
        />
      </div>

      <div className="brand-panel mt-10 flex items-start gap-4 p-5">
        <Terminal size={18} className="mt-0.5 shrink-0 text-accent" />
        <div>
          <h3 className="text-[0.96rem] font-semibold">{t("download.cli.title")}</h3>
          <p className="mt-1 text-[0.86rem] leading-relaxed text-ink/54">
            {fr
              ? "La même version en ligne de commande, pour les machines sans interface. Elle s'installe en une commande et se met à jour depuis ce site."
              : "The same version on the command line, for machines without a display. One command to install, and it updates from this site."}
          </p>
          <div className="mt-3 grid gap-1.5">
            <code className="block font-mono text-[0.8125rem] text-ink/72">npm i -g proofcore</code>
            <code className="block font-mono text-[0.75rem] text-ink/48">
              {fr ? "# déjà installée ? la mettre à jour :" : "# already installed? update it:"}
            </code>
            <code className="block font-mono text-[0.8125rem] text-ink/72">
              proofcore update --yes
            </code>
            <code className="block font-mono text-[0.75rem] text-ink/48">
              {fr
                ? "# ou l'installateur autonome de la colonne de votre système, sans Node installé"
                : "# or the standalone installer in your system's column, with no Node installed"}
            </code>
          </div>
        </div>
      </div>

      {state === "empty" || state === "error" ? (
        <p className="mt-6 text-[0.82rem] text-ink/46">
          {state === "error"
            ? fr
              ? "Les versions sont momentanément indisponibles. Rien n'est inventé : réessayez dans une minute, ou installez par npm (commande ci-dessus)."
              : "Releases are temporarily unavailable. Nothing is invented: try again in a minute, or install through npm (command above)."
            : t("download.fallback")}
        </p>
      ) : null}
    </Section>
  );
}

function DownloadCard({
  icon: Icon,
  title,
  subtitle,
  asset,
  cli,
  bare,
  highlighted,
  loading,
  cta,
  note,
  fr,
}: {
  icon: typeof Monitor;
  title: string;
  subtitle: string;
  asset: Asset | null;
  cli: Asset | null;
  bare: Asset | null;
  highlighted: boolean;
  loading: boolean;
  cta: string;
  note?: string;
  fr: boolean;
}) {
  const size = asset ? formatSize(asset.size) : null;
  return (
    <article
      className={`grid min-w-0 gap-5 border-b border-line/8 py-6 md:grid-cols-[13rem_minmax(0,1fr)_15rem] md:items-start ${highlighted ? "is-detected" : ""}`}
    >
      <div>
        <h3 className="flex items-baseline gap-2 text-[1.05rem] font-semibold text-ink">
          <Icon size={17} className="shrink-0 self-center text-accent" />
          {title}
          {highlighted ? (
            <span className="text-[0.74rem] font-normal text-accent">
              {fr ? "votre système" : "your system"}
            </span>
          ) : null}
        </h3>
        <p className="mt-1 text-[0.84rem] text-ink/54">{subtitle}</p>
        {size ? <p className="mt-1 font-mono text-[0.74rem] text-ink/38">{size}</p> : null}
      </div>

      <div className="order-3 min-w-0 md:order-none">
        {note ? <p className="text-[0.75rem] leading-relaxed text-ink/38">{note}</p> : null}
        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[0.72rem] text-ink/40">
          {cli ? (
            <div className="flex items-baseline gap-1.5">
              <dt className="text-ink/34">CLI</dt>
              <dd className="min-w-0">
                <a
                  href={cli.url}
                  download={cli.name}
                  className="underline-offset-2 hover:underline"
                >
                  {formatSize(cli.size) || cli.name}
                </a>
              </dd>
            </div>
          ) : null}
          {bare ? (
            <div className="flex items-baseline gap-1.5">
              <dt className="text-ink/34">binaire</dt>
              <dd className="min-w-0">
                <a
                  href={bare.url}
                  download={bare.name}
                  className="underline-offset-2 hover:underline"
                >
                  {formatSize(bare.size) || bare.name}
                </a>
              </dd>
            </div>
          ) : null}
        </dl>
        {asset ? (
          <p className="mt-2 truncate font-mono text-[0.7rem] text-ink/26" title={asset.name}>
            {asset.name}
          </p>
        ) : null}
      </div>

      <div className="w-full md:justify-self-end md:max-w-[15rem]">
        {asset ? (
          // The install switch (Uiverse, adapted): click plays the download —
          // pulse, fill, then the green "Installed" pill that settles into the
          // documentation link. The plain <a download> stays on the CLI and
          // binary rows below, for people who want the file without the story.
          <InstallSwitch
            installLabel={cta}
            installedLabel={fr ? "Installée" : "Installed"}
            installedHref="/docs"
            className="tech-pill-host w-full"
            errorHint={
              fr
                ? "Le téléchargement n'a pas pu démarrer. Réessayez dans une minute, ou prenez l'installateur du CLI ci-dessous."
                : "The download could not start. Try again in a minute, or take the CLI installer below."
            }
            onInstall={async () => {
              // The browser saves the file from our own origin — no new tab,
              // no release host, no page to land on. The three-second fill is
              // the truth: the file is genuinely this size and this slow.
              const target = document.createElement("a");
              target.href = asset.url;
              target.download = asset.name;
              document.body.appendChild(target);
              target.click();
              target.remove();
              await new Promise((resolve) => setTimeout(resolve, 3_400));
            }}
          />
        ) : (
          <span className="btn w-full justify-center opacity-50" aria-busy={loading || undefined}>
            <DownloadIcon size={15} />
            {loading ? "…" : "—"}
          </span>
        )}
      </div>
    </article>
  );
}
