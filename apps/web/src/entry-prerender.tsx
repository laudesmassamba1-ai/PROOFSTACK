import { prerender } from "react-dom/static";
import { StaticRouter } from "react-router";
import { App } from "./App.js";
import { I18nProvider } from "./i18n/index.js";
import { SessionProvider } from "./lib/session.js";
import { FRENCH_BASE, localizedPath } from "./lib/site-locale.js";
import { ThemeProvider } from "./lib/theme.js";

/**
 * One public page as HTML, written at build time with the components the browser uses: what
 * a search engine reads is the page itself, not a summary kept beside it.
 */
export async function renderPage(path: string, locale: "en" | "fr"): Promise<string> {
  const { prelude } = await prerender(
    <ThemeProvider>
      <I18nProvider initialLocale={locale}>
        <StaticRouter
          location={localizedPath(path, locale)}
          basename={locale === "fr" ? FRENCH_BASE : "/"}
        >
          <SessionProvider>
            <App />
          </SessionProvider>
        </StaticRouter>
      </I18nProvider>
    </ThemeProvider>,
    {
      // Past this size React moves a section to the end of the file and puts it back with an
      // inline script, which the Content-Security-Policy refuses.
      progressiveChunkSize: Number.POSITIVE_INFINITY,
      onError: (error) => {
        throw error;
      },
    }
  );
  return new Response(prelude).text();
}
