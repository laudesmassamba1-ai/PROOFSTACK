import { describe, expect, it } from "vitest";
import {
  buildResourceTree,
  buildSiteTree,
  fileNameOf,
  flattenResourceTree,
  flattenSiteTree,
  resourceTotals,
} from "./site-structure.js";

const pages = [
  { url: "https://example.com/", status: 200, measured: true },
  { url: "https://example.com/feed", status: 200, measured: true },
  { url: "https://example.com/settings/profile", status: 200, measured: false },
  { url: "https://example.com/settings/billing", status: 404, measured: true },
];

describe("site structure", () => {
  it("turns measured URLs into folders and leaves", () => {
    const root = buildSiteTree(pages);
    expect(root.pages).toBe(4);
    const flat = flattenSiteTree(root);
    expect(flat.map(({ node, depth }) => `${depth}:${node.path}`)).toEqual([
      "0:/",
      "1:/feed",
      "1:/settings",
      "2:/settings/billing",
      "2:/settings/profile",
    ]);
    expect(root.children.find((node) => node.name === "settings")?.measured).toBe(1);
  });

  it("keeps the page that sits at the root", () => {
    expect(buildSiteTree(pages).page?.url).toBe("https://example.com/");
  });

  it("marks a document path as a file, not a folder", () => {
    const root = buildSiteTree([
      { url: "https://example.com/", status: 200, measured: true },
      { url: "https://example.com/home-design.html", status: 200, measured: true },
    ]);
    const file = root.children.find((node) => node.name === "home-design.html");
    expect(file?.file).toBe(true);
    expect(file?.page?.url).toBe("https://example.com/home-design.html");
  });

  it("does not mark an extensionless route as a file", () => {
    const root = buildSiteTree([{ url: "https://example.com/v1.2", status: 200, measured: true }]);
    expect(root.children[0]?.file).toBe(false);
  });

  it("arranges referenced files under their real asset folders", () => {
    const tree = buildResourceTree([
      {
        url: "https://example.com/",
        assets: [
          { kind: "script", url: "https://example.com/assets/app.js" },
          { kind: "style", url: "https://example.com/assets/app.css" },
          { kind: "image", url: "https://example.com/img/logo.svg" },
          { kind: "font", url: "https://example.com/fonts/inter.woff2" },
        ],
      },
      {
        url: "https://example.com/feed",
        assets: [{ kind: "script", url: "https://example.com/assets/app.js" }],
      },
    ]);
    expect(flattenResourceTree(tree).map(({ node, depth }) => depth + ":" + node.path)).toEqual([
      "0:/",
      "1:/assets",
      "1:/fonts",
      "1:/img",
    ]);
    expect(resourceTotals(tree)).toEqual({
      files: 4,
      folders: 3,
      kinds: { script: 1, style: 1, image: 1, font: 1 },
    });
    expect(fileNameOf("https://example.com/assets/app.js?v=2")).toBe("app.js");
  });

  it("keeps external hosts separate from the site's own folders", () => {
    const tree = buildResourceTree([
      {
        url: "https://example.com/",
        assets: [
          { kind: "style", url: "https://fonts.googleapis.com/css2?family=Inter" },
          { kind: "image", url: "https://cdn.example.net/media/hero.png" },
          { kind: "script", url: "https://example.com/app.js" },
        ],
      },
    ]);
    expect(tree.folders.map((folder) => folder.name)).toEqual([
      "cdn.example.net",
      "fonts.googleapis.com",
    ]);
    expect(tree.files.map((file) => file.url)).toContain("https://example.com/app.js");
  });
});
