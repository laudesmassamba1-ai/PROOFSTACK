import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App, preloadPage } from "./App.js";
import { ErrorBoundary } from "./components/common/ErrorBoundary.js";
import { I18nProvider } from "./i18n/index.js";
import { initCaretFollower } from "./lib/caret-follower.js";
import { SessionProvider } from "./lib/session.js";
import { FRENCH_BASE, isFrenchPath, withoutLocale } from "./lib/site-locale.js";
import { ThemeProvider } from "./lib/theme.js";
import "./styles/global.css";
import "./styles/v2.css";
import "./styles/studio.css";
import "./styles/premium.css";
import "./styles/site.css";
import "./styles/screens.css";
import "./styles/assistant.css";
import "./styles/site-scan.css";
import "./styles/motion.css";
import "./styles/brand.css";

const container = document.getElementById("root");
if (!container) throw new Error("root element missing");

// The caret follower keeps the line being typed on screen, in every scroller. It is a plain
// DOM helper, not a hook: calling useEffect outside a component throws at render.
initCaretFollower();

const { pathname } = window.location;
// The page is already written in the HTML: keep it on screen until its code is here. A chunk
// that fails to load is reported by the page itself, as it always was.
if (container.hasChildNodes()) await preloadPage(withoutLocale(pathname)).catch(() => undefined);

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <I18nProvider>
          <BrowserRouter basename={isFrenchPath(pathname) ? FRENCH_BASE : "/"}>
            <SessionProvider>
              <App />
            </SessionProvider>
          </BrowserRouter>
        </I18nProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>
);

// `/lang.js` hides a page written in the other language: ours is about to replace it.
requestAnimationFrame(() => delete document.documentElement.dataset.wait);
