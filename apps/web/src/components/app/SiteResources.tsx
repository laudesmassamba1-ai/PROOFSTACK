import { FileCode2, FileImage, FileType2, FolderTree, Palette } from "lucide-react";
import type { ReactNode } from "react";
import {
  buildResourceTree,
  fileNameOf,
  type ResourceFolder,
  resourceTotals,
} from "../../lib/site-structure.js";

interface SitePageLike {
  url: string;
  assets?: { kind: string; url: string }[] | undefined;
}

const KIND_ICON = {
  script: FileCode2,
  style: Palette,
  image: FileImage,
  font: FileType2,
} as const;

const KIND_LABEL: Record<string, { fr: string; en: string }> = {
  script: { fr: "script", en: "script" },
  style: { fr: "style", en: "style" },
  image: { fr: "image", en: "image" },
  font: { fr: "police", en: "font" },
};

function KindIcon({ kind }: { kind: string }) {
  const Icon = KIND_ICON[kind as keyof typeof KIND_ICON] ?? FileCode2;
  return <Icon size={12} aria-hidden />;
}

/**
 * The files the site actually links to, as a directory tree.
 *
 * The URL tree answers "how are the pages arranged"; this answers "what does each
 * page load". Only referenced files are named, never a guessed server path.
 */
export function SiteResources({ pages, fr }: { pages: SitePageLike[]; fr: boolean }) {
  const tree = buildResourceTree(pages);
  const totals = resourceTotals(tree);
  if (totals.files === 0) return null;
  const render = (folder: ResourceFolder, depth: number): ReactNode => (
    <li key={folder.path}>
      {depth > 0 ? (
        <span className="scan-resource-folder">
          <FolderTree size={12} aria-hidden />
          {folder.name}/
        </span>
      ) : (
        <span className="scan-resource-folder">
          <FolderTree size={12} aria-hidden />/
        </span>
      )}
      <ul>
        {folder.files.map((file) => (
          <li key={file.url} className="scan-resource-file">
            <KindIcon kind={file.kind} />
            <span className="scan-resource-name">{fileNameOf(file.url)}</span>
            <span className="scan-resource-kind">
              {KIND_LABEL[file.kind]?.[fr ? "fr" : "en"] ?? file.kind}
            </span>
          </li>
        ))}
        {folder.folders.map((child) => render(child, depth + 1))}
      </ul>
    </li>
  );
  return (
    <details className="scan-resources">
      <summary>
        <FolderTree size={14} aria-hidden />
        <span>{fr ? "Fichiers et ressources" : "Files and resources"}</span>
        <span className="scan-resources-count">
          {totals.files} {fr ? "fichier(s)" : "file(s)"} · {totals.folders}{" "}
          {fr ? "dossier(s)" : "folder(s)"}
        </span>
      </summary>
      <p>
        {fr
          ? "Fichiers réellement référencés par les pages lues, sous leurs dossiers d’URL. Les fichiers chargés uniquement par JavaScript peuvent manquer."
          : "Files the read pages actually reference, under their URL folders. Files loaded only by JavaScript may be missing."}
      </p>
      <ul className="scan-resource-tree">{render(tree, 0)}</ul>
    </details>
  );
}
