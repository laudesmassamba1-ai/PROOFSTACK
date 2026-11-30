/**
 * The site's URL hierarchy, derived only from pages the crawl actually read.
 *
 * A flat list answers "what was measured"; it does not answer "how is this site built".
 * This tree is the second answer: segments become folders, the page sits at its exact
 * path, and every node carries the measured/skipped counts of its subtree.
 */

export interface SitePageLike {
  url: string;
  finalUrl?: string;
  status: number;
  measured: boolean;
  title?: string | null;
  bytes?: number;
  depth?: number;
  error?: string | null;
  findings?: { status: string }[];
}

export interface SiteNode {
  /** Path segment, or "/" for the root. */
  name: string;
  /** Full pathname represented by the node. */
  path: string;
  /** True when the segment names a document (page.html), not a folder. */
  file?: boolean;
  /** The page at this exact path, when one was read. */
  page?: SitePageLike;
  children: SiteNode[];
  pages: number;
  measured: number;
}

function pathOf(raw: string): string {
  try {
    const url = new URL(raw);
    return url.pathname === "" ? "/" : url.pathname;
  } catch {
    return raw.startsWith("/") ? raw : `/${raw}`;
  }
}

export function buildSiteTree(pages: SitePageLike[]): SiteNode {
  const root: SiteNode = { name: "/", path: "/", children: [], pages: 0, measured: 0 };
  const ordered = [...pages].sort((a, b) => pathOf(a.url).localeCompare(pathOf(b.url)));

  for (const page of ordered) {
    const pathname = pathOf(page.url);
    const segments = pathname.split("/").filter(Boolean);
    let node = root;
    root.pages += 1;
    if (page.measured) root.measured += 1;
    if (segments.length === 0) {
      node.page = page;
      continue;
    }
    let prefix = "";
    for (const [index, segment] of segments.entries()) {
      prefix += `/${segment}`;
      let child = node.children.find((candidate) => candidate.name === segment);
      if (!child) {
        child = {
          name: segment,
          path: prefix,
          file: index === segments.length - 1 && /\.[a-z0-9]{2,8}$/i.test(segment),
          children: [],
          pages: 0,
          measured: 0,
        };
        node.children.push(child);
      }
      child.pages += 1;
      if (page.measured) child.measured += 1;
      node = child;
    }
    node.page = page;
  }
  return root;
}

export function flattenSiteTree(node: SiteNode, depth = 0): { node: SiteNode; depth: number }[] {
  return [{ node, depth }, ...node.children.flatMap((child) => flattenSiteTree(child, depth + 1))];
}

/**
 * Files the site actually linked to, arranged like a directory tree.
 *
 * This is the filesystem-shaped view the URL tree cannot give: scripts, styles,
 * images and fonts sit under their real asset folders. It only names files the
 * pages reference; it never guesses a server path that was not published.
 */
export interface SiteResource {
  url: string;
  kind: string;
  /** Path of the page that referenced this file. */
  page: string;
}

export interface ResourceFolder {
  name: string;
  path: string;
  folders: ResourceFolder[];
  files: SiteResource[];
}

interface AssetLike {
  kind: string;
  url: string;
}

interface AssetPageLike {
  url: string;
  assets?: AssetLike[] | undefined;
}

export function fileNameOf(raw: string): string {
  try {
    const path = new URL(raw).pathname;
    const name = path.split("/").filter(Boolean).pop();
    return name ? decodeURIComponent(name) : raw;
  } catch {
    return raw;
  }
}

export function buildResourceTree(pages: AssetPageLike[]): ResourceFolder {
  const root: ResourceFolder = { name: "/", path: "/", folders: [], files: [] };
  const seen = new Set<string>();
  let siteOrigin = "";
  try {
    siteOrigin = new URL(pages[0]?.url ?? "").origin;
  } catch {
    siteOrigin = "";
  }
  for (const page of [...pages].sort((a, b) => pathOf(a.url).localeCompare(pathOf(b.url)))) {
    for (const asset of page.assets ?? []) {
      const key = `${asset.kind}:${asset.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let pathname: string;
      let externalHost = "";
      try {
        const parsed = new URL(asset.url);
        pathname = parsed.pathname;
        if (siteOrigin && parsed.origin !== siteOrigin) externalHost = parsed.hostname;
      } catch {
        pathname = asset.url;
      }
      const segments = pathname.split("/").filter(Boolean);
      if (externalHost) segments.unshift(externalHost);
      let node = root;
      let prefix = "";
      for (const segment of segments.slice(0, -1)) {
        prefix += `/${segment}`;
        let child = node.folders.find((candidate) => candidate.name === segment);
        if (!child) {
          child = { name: segment, path: prefix, folders: [], files: [] };
          node.folders.push(child);
        }
        node = child;
      }
      node.files.push({ url: asset.url, kind: asset.kind, page: page.url });
    }
  }
  const sort = (folder: ResourceFolder): void => {
    folder.folders.sort((a, b) => a.name.localeCompare(b.name));
    folder.files.sort((a, b) => fileNameOf(a.url).localeCompare(fileNameOf(b.url)));
    folder.folders.forEach(sort);
  };
  sort(root);
  return root;
}

export function flattenResourceTree(
  node: ResourceFolder,
  depth = 0
): { node: ResourceFolder; depth: number }[] {
  return [
    { node, depth },
    ...node.folders.flatMap((child) => flattenResourceTree(child, depth + 1)),
  ];
}

export function resourceTotals(node: ResourceFolder): {
  files: number;
  folders: number;
  kinds: Record<string, number>;
} {
  const kinds: Record<string, number> = {};
  let files = node.files.length;
  let folders = node.folders.length;
  for (const file of node.files) kinds[file.kind] = (kinds[file.kind] ?? 0) + 1;
  for (const child of node.folders) {
    const totals = resourceTotals(child);
    files += totals.files;
    folders += totals.folders;
    for (const [kind, count] of Object.entries(totals.kinds)) {
      kinds[kind] = (kinds[kind] ?? 0) + count;
    }
  }
  return { files, folders, kinds };
}
