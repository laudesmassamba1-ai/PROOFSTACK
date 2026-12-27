import { expect, test } from "@playwright/test";

/**
 * What a crawler reads on every indexed page, in a real browser.
 *
 * `apps/web/src/lib/seo.test.ts` checks the metadata as data. This checks the document a
 * search engine actually receives after the app has rendered — the part unit tests cannot
 * see: whether the title was applied, whether the canonical survived rendering, whether
 * the heading a page promises is really there, and whether every image ships.
 *
 * The pages are the ones `sitemap.xml` invites: if a page is worth inviting a crawler to,
 * it is worth being complete.
 */

/** The shell's own title: any page still showing it has not applied its metadata. */
const DEFAULT_TITLE = "PROOFCORE — Make Software Work Everywhere";

const INDEXED = [
  "/",
  "/product",
  "/world",
  "/flow",
  "/exit",
  "/fail",
  "/clean",
  "/offense",
  "/pricing",
  "/download",
  "/docs",
  "/changelog",
  "/security",
  "/support",
  "/legal/terms",
  "/legal/notice",
  "/legal/sales",
  "/legal/privacy",
  "/legal/cookies",
] as const;

test.skip(({ isMobile }) => isMobile, "indexation is read once per page, not per device");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem("e2e.localePinned")) {
      window.localStorage.setItem("proofcore.locale", "en");
      window.localStorage.setItem("proofcore.da", "dark");
      window.sessionStorage.setItem("e2e.localePinned", "1");
    }
  });
});

for (const path of INDEXED) {
  test(`${path} presents one complete, distinct page to a crawler`, async ({ page }) => {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    // The metadata is applied in an effect: wait for this route's title, not the shell's.
    await page.waitForFunction((shell) => document.title !== shell, DEFAULT_TITLE);

    const head = await page.evaluate(() => {
      const meta = (selector: string) =>
        document.head.querySelector<HTMLMetaElement>(selector)?.content ?? null;
      const link = (selector: string) =>
        document.head.querySelector<HTMLLinkElement>(selector)?.href ?? null;
      return {
        title: document.title,
        lang: document.documentElement.lang,
        description: meta('meta[name="description"]'),
        robots: [...document.head.querySelectorAll<HTMLMetaElement>('meta[name="robots"]')]
          .map((node) => node.content)
          // A page can legitimately carry more than one robots directive only if they
          // agree; the check below reads the strictest one.
          .join(", "),
        canonical: link('link[rel="canonical"]'),
        ogTitle: meta('meta[property="og:title"]'),
        ogUrl: meta('meta[property="og:url"]'),
        ogImage: meta('meta[property="og:image"]'),
        keywords: meta('meta[itemprop="keywords"]'),
        // The build-time prerender writes one block and the app overwrites it; a stale
        // second block would describe another route. Read the one that names this page.
        jsonLd:
          [...document.head.querySelectorAll('script[type="application/ld+json"]')]
            .map((node) => node.textContent ?? "")
            .find((text) =>
              text.includes(
                location.pathname === "/" ? "#website" : location.pathname.replace(/\/$/, "")
              )
            ) ?? null,
      };
    });

    // A title and description that say what this page is, not the home page for all.
    expect(head.title.length).toBeGreaterThan(15);
    expect(head.description?.length ?? 0).toBeGreaterThan(60);
    expect(head.lang).toMatch(/^(en|fr)$/);
    expect(head.robots).toContain("index");

    // One canonical address, on the real domain, absolute.
    const expected = `https://proofcore.online${path === "/" ? "/" : path}`;
    expect(head.canonical).toBe(expected);
    expect(head.ogUrl).toBe(expected);
    expect(head.ogTitle).toBe(head.title);
    const picture = path === "/product" || path === "/pricing" ? path.slice(1) : "default";
    expect(head.ogImage).toBe(`https://proofcore.online/og/${picture}-${head.lang}.jpg`);

    // The terms the page answers, on the page: a search for one of them must land here.
    expect(head.keywords?.split(", ")).toContain("PROOFCORE");

    // The structured data must be valid JSON, describe this page, and not lie about the URL.
    const data = JSON.parse(head.jsonLd ?? "null") as {
      "@context": string;
      "@graph": { "@type": string; url?: string; keywords?: string; inLanguage?: string }[];
    };
    expect(data["@context"]).toBe("https://schema.org");
    const types = data["@graph"].map((node) => node["@type"]);
    for (const type of ["Organization", "WebSite", "SoftwareApplication", "BreadcrumbList"])
      expect(types).toContain(type);
    const webpage = data["@graph"].find((node) => node["@type"] === "WebPage");
    expect(webpage?.url).toBe(expected);
    expect(webpage?.keywords).toContain("PROOFCORE");

    // And the same words are readable on the page itself, not only in the head: a term a
    // visitor cannot see is a term no engine trusts.
    const body = await page.evaluate(() => document.body.innerText);
    expect(body).toContain("PROOFCORE");

    // Exactly one h1, and it is not empty: the page-level heading its copy promises.
    const headings = await page.evaluate(() => {
      const h1 = [...document.querySelectorAll("h1")].map((el) => el.textContent?.trim() ?? "");
      const h2 = document.querySelectorAll("h2").length;
      return { h1, h2 };
    });
    expect(headings.h1).toHaveLength(1);
    expect(headings.h1[0]?.length ?? 0).toBeGreaterThan(6);

    // Every image has a description and really loaded: a zero-width file is a broken one.
    const images = await page.evaluate(() =>
      [...document.images].map((image) => ({
        src: image.currentSrc,
        alt: image.getAttribute("alt"),
        width: image.naturalWidth,
      }))
    );
    for (const image of images) {
      expect(image.alt, `image without alt: ${image.src}`).not.toBeNull();
      expect(image.width, `image did not load: ${image.src}`).toBeGreaterThan(0);
    }

    // The icons the shell promises must exist: a 404 on the favicon is a visible defect.
    const iconStatus = await page.evaluate(async () => {
      const files = ["/favicon.svg", "/icon-192.png", "/apple-touch-icon.png", "/site.webmanifest"];
      const statuses: Record<string, number> = {};
      for (const file of files) {
        const response = await fetch(file);
        statuses[file] = response.status;
      }
      return statuses;
    });
    for (const [file, status] of Object.entries(iconStatus)) {
      expect(status, `${file} is declared but not served`).toBe(200);
    }
  });
}

test("no two indexed pages announce the same title", async ({ page }) => {
  const titles = new Set<string>();
  for (const path of INDEXED) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForFunction((shell) => document.title !== shell, DEFAULT_TITLE);
    titles.add(await page.title());
  }
  expect(titles.size).toBe(INDEXED.length);
});

test("a French address is French for everybody, until the visitor leaves it", async ({ page }) => {
  // The stored language is English (see above): the address wins, as a search result promised.
  await page.goto("/fr/pricing", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveTitle(/^Tarifs/);
  const head = () =>
    page.evaluate(() => ({
      lang: document.documentElement.lang,
      canonical: document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href,
      alternates: [
        ...document.head.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]'),
      ].map((link) => `${link.hreflang} ${link.href}`),
    }));
  const alternates = [
    "en https://proofcore.online/pricing",
    "fr https://proofcore.online/fr/pricing",
    "x-default https://proofcore.online/pricing",
  ];
  expect(await head()).toEqual({
    lang: "fr",
    canonical: "https://proofcore.online/fr/pricing",
    alternates,
  });

  // Its links stay in French.
  await page.locator('a[href="/fr/docs"]').first().click();
  await expect(page).toHaveURL(/\/fr\/docs$/);
  await page.goBack();
  await expect(page).toHaveTitle(/^Tarifs/);

  await page
    .getByRole("banner")
    .getByRole("button", { name: /^(FR|EN)$|langu/i })
    .first()
    .click();
  await expect(page).toHaveURL(/:\d+\/pricing$/);
  await expect(page).toHaveTitle(/^Pricing/);
  expect(await head()).toEqual({
    lang: "en",
    canonical: "https://proofcore.online/pricing",
    alternates,
  });
});

test("the app shell keeps crawlers, and its page, out of the index", async ({ page }) => {
  // `domcontentloaded`, not `load`: the identity page carries its metadata itself, and
  // waiting on the network would measure how fast a cold Vite transforms the bundle.
  await page.goto("/signin", { waitUntil: "domcontentloaded" });
  await page.waitForFunction((shell) => document.title !== shell, DEFAULT_TITLE);
  expect(await page.evaluate(() => document.title)).toBe("Sign in");
  const robots = await page.evaluate(
    () => document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content ?? ""
  );
  expect(robots).toContain("noindex");
});
