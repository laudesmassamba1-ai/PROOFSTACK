import { Check, Minus } from "lucide-react";
import { buildSiteTree, type SiteNode } from "../../lib/site-structure.js";

/**
 * The hierarchy the crawl actually saw. A flat table says what was measured; this says
 * how the site is organised, and which branches were not opened.
 */
export function SiteTree({
  pages,
  fr,
}: {
  pages: { url: string; status: number; measured: boolean; title?: string | null }[];
  fr: boolean;
}) {
  const tree = buildSiteTree(pages);
  return (
    <details className="scan-site-tree" open={pages.length <= 24}>
      <summary>
        {fr
          ? `Arborescence du site — ${tree.pages} page(s)`
          : `Site hierarchy — ${tree.pages} page(s)`}
      </summary>
      <p className="scan-auth-hint">
        {fr
          ? "Chaque segment est un dossier d'URL, sauf le dernier quand il nomme un document (page.html). Une coche signifie que la page a été mesurée ; un tiret qu'elle a été découverte mais non mesurée. Cette vue décrit les URL publiques, pas les fichiers du serveur."
          : "Each segment is a URL folder, except the last when it names a document (page.html). A check means the page was measured; a dash means it was discovered but not measured. This view describes public URLs, not server files."}
      </p>
      <ul className="scan-tree">
        <Node node={tree} depth={0} fr={fr} />
      </ul>
    </details>
  );
}

function Node({ node, depth, fr }: { node: SiteNode; depth: number; fr: boolean }) {
  const label = node.name === "/" ? "/" : node.file ? node.name : `${node.name}/`;
  return (
    <li className="scan-tree-node">
      <span className="scan-tree-label" style={{ paddingLeft: depth * 14 }}>
        <span className="scan-tree-mark" aria-hidden>
          {node.page ? (
            node.measured ? (
              <Check size={11} />
            ) : (
              <Minus size={11} />
            )
          ) : (
            <span className="scan-tree-folder">/</span>
          )}
        </span>
        <span className="scan-tree-name">{label}</span>
        <span className="scan-tree-meta">
          {node.page
            ? `HTTP ${node.page.status} · ${node.page.measured ? (fr ? "mesurée" : "measured") : fr ? "non mesurée" : "not measured"}`
            : `${node.pages} ${fr ? "page(s)" : "page(s)"}`}
        </span>
      </span>
      {node.page?.title ? (
        <span className="scan-tree-title" style={{ paddingLeft: depth * 14 + 26 }}>
          {node.page.title.slice(0, 72)}
        </span>
      ) : null}
      {node.children.length > 0 ? (
        <ul className="scan-tree-children">
          {node.children.map((child) => (
            <Node key={child.path} node={child} depth={depth + 1} fr={fr} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
