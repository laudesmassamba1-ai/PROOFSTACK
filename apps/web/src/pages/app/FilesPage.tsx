import { FileCode2, FolderOpen, RotateCcw, ShieldCheck, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import {
  auditLocalFiles,
  type LocalAuditReport,
  type LocalFile,
  type LocalFinding,
  ruleLabel,
} from "../../lib/localAudit.js";

/**
 * Analyse d'un dossier, sans serveur.
 *
 * Le client choisit un dossier (ou quelques fichiers). Le navigateur lit les textes, les
 * passe à `auditLocalFiles`, et affiche les constats. Aucun `fetch` n'existe dans ce
 * fichier : le code source ne peut pas quitter la machine par cet écran, et l'écran le
 * dit sans le promettre deux fois.
 *
 * Deux entrées, parce que les deux gestes existent : un dossier complet pour un projet, et
 * quelques fichiers quand on veut vérifier un seul livrable.
 */

const MAX_BYTES = 2_000_000;
/** Au-delà, le navigateur lit lentement et l'écran n'apporte plus rien. */
const MAX_FILES = 600;

export function FilesPage() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [files, setFiles] = useState<LocalFile[] | null>(null);
  const [report, setReport] = useState<LocalAuditReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const folderRef = useRef<HTMLInputElement | null>(null);

  // `webkitdirectory` n'est pas une prop React connue : elle est posée sur l'élément,
  // pas dans le JSX, pour ne pas dépendre d'un attribut non typé.
  useEffect(() => {
    if (folderRef.current) folderRef.current.setAttribute("webkitdirectory", "");
  }, []);

  const readFiles = useCallback(async (list: FileList | File[]) => {
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const picked = Array.from(list).slice(0, MAX_FILES);
      const loaded: LocalFile[] = [];
      for (const file of picked) {
        if (file.size > MAX_BYTES) continue;
        const text = await file.text();
        // Le chemin relatif vient de `webkitRelativePath` pour un dossier, du nom seul
        // pour une sélection de fichiers.
        const path =
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        loaded.push({ path, text });
      }
      setFiles(loaded);
      setReport(auditLocalFiles(loaded));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }, []);

  const onDrop = useCallback(
    async (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(false);
      const entries = Array.from(event.dataTransfer.files ?? []);
      if (entries.length > 0) await readFiles(entries);
    },
    [readFiles]
  );

  const reset = () => {
    setFiles(null);
    setReport(null);
    setError(null);
    if (folderRef.current) folderRef.current.value = "";
  };

  const byFile = useMemo(() => {
    if (!report) return [];
    const groups = new Map<string, LocalFinding[]>();
    for (const finding of report.findings) {
      const list = groups.get(finding.path) ?? [];
      list.push(finding);
      groups.set(finding.path, list);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [report]);

  return (
    <div className="app-page app-files-page scr ws-enter">
      <PageHeader
        title={fr ? "Fichiers de code" : "Code files"}
        description={
          fr
            ? "Donnez un dossier ou quelques fichiers. Votre navigateur les lit et signale les défauts, ligne par ligne."
            : "Give a folder or a few files. Your browser reads them and reports defects, line by line."
        }
        actions={
          files ? (
            <button type="button" className="app-btn" onClick={reset}>
              <RotateCcw size={16} /> {fr ? "Choisir autre chose" : "Pick something else"}
            </button>
          ) : undefined
        }
      />

      {/* Le glisser-déposer est un raccourci, pas le seul chemin : les deux boutons de la
          zone ouvrent le sélecteur au clavier. La zone n'est donc pas un contrôle et ne
          porte pas de rôle de bouton. */}
      {!report ? (
        <>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: le clavier passe par les deux boutons. */}
          <div
            className={`files-drop${dragging ? " is-over" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => void onDrop(event)}
          >
            <FolderOpen size={36} strokeWidth={1.5} className="files-drop-icon" aria-hidden />
            <p className="files-drop-title">
              {fr ? "Déposez des fichiers ici" : "Drop files here"}
            </p>
            <p className="files-drop-note">
              {fr
                ? `Fichiers texte, ${MAX_FILES} au plus, 2 Mo chacun. Les binaires sont comptés et ignorés.`
                : `Text files, up to ${MAX_FILES}, 2 MB each. Binaries are counted and skipped.`}
            </p>
            <div className="files-drop-actions">
              <button
                type="button"
                className="app-btn app-btn-primary"
                disabled={busy}
                onClick={() => folderRef.current?.click()}
              >
                <FolderOpen size={16} />
                {busy
                  ? fr
                    ? "Lecture…"
                    : "Reading…"
                  : fr
                    ? "Choisir un dossier"
                    : "Choose a folder"}
              </button>
              <label className="app-btn files-pick">
                <Upload size={16} aria-hidden />
                {fr ? "Choisir des fichiers" : "Choose files"}
                <input
                  id="files-input"
                  type="file"
                  multiple
                  onChange={(event) => {
                    if (event.target.files) void readFiles(event.target.files);
                  }}
                />
              </label>
              <input
                id="files-folder"
                ref={folderRef}
                type="file"
                multiple
                onChange={(event) => {
                  if (event.target.files) void readFiles(event.target.files);
                }}
              />
            </div>
            <p className="files-promise">
              <ShieldCheck size={16} aria-hidden />
              {fr
                ? "Aucune requête réseau : le contenu des fichiers ne quitte pas cette page."
                : "No network request: the file contents never leave this page."}
            </p>
            {error ? (
              <p className="files-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <section className="files-summary" aria-live="polite">
            <div>
              <span className="files-summary-value">{report.filesRead}</span>
              <span className="app-eyebrow">{fr ? "Fichiers lus" : "Files read"}</span>
            </div>
            <div>
              <span className="files-summary-value">{report.totals.fail}</span>
              <span className="app-eyebrow">{fr ? "Échecs" : "Failures"}</span>
            </div>
            <div>
              <span className="files-summary-value">{report.totals.warn}</span>
              <span className="app-eyebrow">{fr ? "Avertissements" : "Warnings"}</span>
            </div>
            <div>
              <span className="files-summary-value">{report.filesSkipped}</span>
              <span className="app-eyebrow">{fr ? "Binaires ignorés" : "Binaries skipped"}</span>
            </div>
            <p className="files-verdict" data-blocked={report.blocked ? "true" : "false"}>
              {report.blocked
                ? fr
                  ? "À corriger avant de publier"
                  : "Fix these before you publish"
                : report.findings.length === 0
                  ? fr
                    ? "Rien à signaler dans ces règles"
                    : "Nothing to report under these rules"
                  : fr
                    ? "Rien de bloquant, mais des points à regarder"
                    : "Nothing blocking, but worth a look"}
            </p>
          </section>

          {byFile.length === 0 ? (
            <p className="files-clean">
              {fr
                ? "Les règles vérifiées ici n'ont trouvé aucun défaut. Ce n'est pas une preuve d'absence de défaut : sept règles ne font pas un audit complet."
                : "The rules checked here found no defect. That is not proof there is none: seven rules are not a full audit."}
            </p>
          ) : (
            <ul className="files-groups">
              {byFile.map(([path, findings]) => (
                <li key={path} className="files-group">
                  <p className="files-group-path">
                    <FileCode2 size={16} aria-hidden /> {path}
                  </p>
                  <ul>
                    {findings.map((finding) => (
                      <li
                        key={`${finding.id}:${finding.line ?? "fichier"}:${finding.observed.slice(0, 24)}`}
                        className="files-finding"
                        data-status={finding.status}
                      >
                        <span className="files-finding-head">
                          <span className="files-status">
                            {finding.status === "FAIL"
                              ? fr
                                ? "Échec"
                                : "Failed"
                              : finding.status === "WARN"
                                ? fr
                                  ? "Avertissement"
                                  : "Warning"
                                : finding.status}
                          </span>
                          <strong>{ruleLabel(finding.id)[fr ? "fr" : "en"]}</strong>
                          <span className="files-rule">
                            {finding.id}
                            {finding.line ? ` · ${fr ? "ligne" : "line"} ${finding.line}` : ""}
                          </span>
                        </span>
                        <span className="files-observed">{finding.observed}</span>
                        <span className="files-why">{finding.why}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}

          <p className="files-count">
            {fr
              ? `Analyse faite dans ce navigateur. Aucun fichier envoyé.`
              : `Analysed in this browser. No file was sent.`}
          </p>
        </>
      )}
    </div>
  );
}
