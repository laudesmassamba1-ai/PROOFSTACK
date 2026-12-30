import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes } from "react-router";
import { LogoMotion } from "./components/brand/LogoMotion.js";
import { type MessageKey, useI18n } from "./i18n/index.js";
import { BrandLayout } from "./layouts/BrandLayout.js";
import { installHapticDelegation } from "./lib/haptics.js";
import { type PageMeta, usePageMeta } from "./lib/page-meta.js";
import { INDEXABLE, PAGES } from "./lib/pages.js";
import { routeChunk } from "./lib/route-chunk.js";

/** Route-level splitting keeps marketing, docs, the workspace and admin apart. */
const Home = routeChunk(() => import("./pages/Home.js").then((m) => m.Home));
const Product = routeChunk(() => import("./pages/Product.js").then((m) => m.Product));
const MarketingModulePage = routeChunk(() =>
  import("./pages/ModulePage.js").then((m) => m.ModulePage)
);
const Pricing = routeChunk(() => import("./pages/Pricing.js").then((m) => m.Pricing));
const Welcome = routeChunk(() => import("./pages/Welcome.js").then((m) => m.Welcome));
const DownloadPage = routeChunk(() => import("./pages/Download.js").then((m) => m.DownloadPage));
const Docs = routeChunk(() => import("./pages/Docs.js").then((m) => m.Docs));
const Changelog = routeChunk(() => import("./pages/Changelog.js").then((m) => m.Changelog));
const Security = routeChunk(() => import("./pages/Security.js").then((m) => m.Security));
const ForgotPassword = lazy(() =>
  import("./pages/Account.js").then((m) => ({ default: m.ForgotPassword }))
);
const ResetPassword = lazy(() =>
  import("./pages/Account.js").then((m) => ({ default: m.ResetPassword }))
);
const VerifyEmail = lazy(() =>
  import("./pages/Account.js").then((m) => ({ default: m.VerifyEmail }))
);
const Support = routeChunk(() => import("./pages/Account.js").then((m) => m.Support));
const Notice = routeChunk(() => import("./pages/Legal.js").then((m) => m.Notice));
const Sales = routeChunk(() => import("./pages/Legal.js").then((m) => m.Sales));
const Terms = routeChunk(() => import("./pages/Legal.js").then((m) => m.Terms));
const Privacy = routeChunk(() => import("./pages/Legal.js").then((m) => m.Privacy));
const Cookies = routeChunk(() => import("./pages/Legal.js").then((m) => m.Cookies));
const Auth = lazy(() => import("./pages/Auth.js").then((m) => ({ default: m.Auth })));
const DeviceApproval = lazy(() =>
  import("./pages/DeviceApproval.js").then((m) => ({ default: m.DeviceApproval }))
);
const NotFound = routeChunk(() => import("./pages/NotFound.js").then((m) => m.NotFound));
const AppNotFound = lazy(() =>
  import("./pages/NotFound.js").then((m) => ({ default: m.AppNotFound }))
);
const AppLayout = lazy(() =>
  import("./layouts/AppLayout.js").then((m) => ({ default: m.AppLayout }))
);
const Overview = lazy(() =>
  import("./pages/app/Overview.js").then((m) => ({ default: m.Overview }))
);
const WorkspacePage = lazy(() =>
  import("./pages/app/Workspace.js").then((m) => ({ default: m.WorkspacePage }))
);
const Projects = lazy(() =>
  import("./pages/app/Projects.js").then((m) => ({ default: m.Projects }))
);
const ProjectDetail = lazy(() =>
  import("./pages/app/ProjectDetail.js").then((m) => ({ default: m.ProjectDetail }))
);
const AppModulePage = lazy(() =>
  import("./pages/app/ModulePage.js").then((m) => ({ default: m.ModulePage }))
);
const ProjectConfigPage = lazy(() =>
  import("./pages/app/ProjectConfig.js").then((m) => ({ default: m.ProjectConfigPage }))
);
const InteractPage = lazy(() =>
  import("./pages/app/Interact.js").then((m) => ({ default: m.InteractPage }))
);
const ScanPage = lazy(() =>
  import("./pages/app/Scan.js").then((module) => ({ default: module.ScanPage }))
);
const FlowStudioPage = lazy(() =>
  import("./pages/app/FlowStudio.js").then((module) => ({ default: module.FlowStudioPage }))
);
const StartPage = lazy(() =>
  import("./pages/app/Start.js").then((module) => ({ default: module.StartPage }))
);
const GuidePage = lazy(() =>
  import("./pages/app/Guide.js").then((module) => ({ default: module.GuidePage }))
);
const ModulesIndex = lazy(() =>
  import("./pages/app/ModulesIndex.js").then((m) => ({ default: m.ModulesIndexPage }))
);
const Cli = lazy(() => import("./pages/app/Cli.js").then((m) => ({ default: m.Cli })));
const TerminalPage = lazy(() =>
  import("./pages/app/Terminal.js").then((m) => ({ default: m.TerminalPage }))
);
const CliDocs = lazy(() => import("./pages/app/CliDocs.js").then((m) => ({ default: m.CliDocs })));
const Billing = lazy(() => import("./pages/app/Billing.js").then((m) => ({ default: m.Billing })));
const Checkout = lazy(() =>
  import("./pages/app/Checkout.js").then((m) => ({ default: m.Checkout }))
);
const ReceiptPage = lazy(() =>
  import("./pages/app/ReceiptPage.js").then((m) => ({ default: m.ReceiptPage }))
);
const CheckoutReturn = lazy(() =>
  import("./pages/app/Checkout.js").then((m) => ({ default: m.CheckoutReturn }))
);
const Notifications = lazy(() =>
  import("./pages/app/Notifications.js").then((m) => ({ default: m.NotificationsPage }))
);
const Settings = lazy(() =>
  import("./pages/app/Settings.js").then((m) => ({ default: m.Settings }))
);
const AdminEmails = lazy(() =>
  import("./pages/app/AdminEmails.js").then((m) => ({ default: m.AdminEmails }))
);
const Admin = lazy(() => import("./pages/app/Admin.js").then((m) => ({ default: m.Admin })));
const AiChat = lazy(() => import("./pages/app/AiChat.js").then((m) => ({ default: m.AiChatPage })));
const RemediationsPage = lazy(() =>
  import("./pages/app/Remediations.js").then((m) => ({ default: m.RemediationsPage }))
);
const FilesPage = lazy(() =>
  import("./pages/app/FilesPage.js").then((m) => ({ default: m.FilesPage }))
);
const OnboardingPage = lazy(() =>
  import("./pages/app/Onboarding.js").then((m) => ({ default: m.OnboardingPage }))
);
const FunnelPage = lazy(() => import("./pages/app/Funnel.js").then((m) => ({ default: m.Funnel })));
const AnalysesPage = lazy(() =>
  import("./pages/app/Analyses.js").then((m) => ({ default: m.AnalysesPage }))
);
const LocalAgent = lazy(() =>
  import("./pages/app/LocalAgent.js").then((m) => ({ default: m.LocalAgentPage }))
);

/** The page behind each public address, so the browser can fetch it before taking over. */
const PUBLIC_CHUNKS: Record<string, { preload: () => Promise<void> }> = {
  [PAGES.home.path]: Home,
  [PAGES.product.path]: Product,
  [PAGES.world.path]: MarketingModulePage,
  [PAGES.flow.path]: MarketingModulePage,
  [PAGES.exit.path]: MarketingModulePage,
  [PAGES.fail.path]: MarketingModulePage,
  [PAGES.clean.path]: MarketingModulePage,
  [PAGES.offense.path]: MarketingModulePage,
  [PAGES.pricing.path]: Pricing,
  [PAGES.download.path]: DownloadPage,
  [PAGES.docs.path]: Docs,
  [PAGES.changelog.path]: Changelog,
  [PAGES.security.path]: Security,
  [PAGES.support.path]: Support,
  [PAGES.terms.path]: Terms,
  [PAGES.notice.path]: Notice,
  [PAGES.sales.path]: Sales,
  [PAGES.privacy.path]: Privacy,
  [PAGES.cookies.path]: Cookies,
};

/** For a page already written in the HTML. `path`: language-neutral. */
export async function preloadPage(path: string): Promise<void> {
  await (PUBLIC_CHUNKS[path] ?? NotFound).preload();
}

function RouteFallback() {
  const { locale } = useI18n();
  return (
    <div
      className="grid min-h-screen place-items-center bg-brand-black"
      role="status"
      aria-live="polite"
    >
      <div className="pc-wait">
        <LogoMotion state="loading" on="ink" size={64} />
        <span className="eyebrow pc-wait-word">{locale === "fr" ? "Chargement" : "Loading"}</span>
      </div>
    </div>
  );
}

/**
 * One route's page, under the metadata a crawler reads.
 *
 * The app is one HTML document for every address, so without this `/world`, `/pricing`
 * and `/docs` all announced the home page: the same title, the same description, the same
 * canonical link. The wrapper is what makes each route a page of its own.
 */
function Page({ meta, children }: { meta: PageMeta; children: React.ReactNode }) {
  const { locale, t } = useI18n();
  // The site's sections, so the structured data describes the outline a crawler would
  // otherwise have to rebuild by crawling every page.
  const sections = INDEXABLE.map((page) => ({
    to: page.path,
    label: page.navKey ? t(page.navKey as MessageKey) : page[locale].title,
  }));
  usePageMeta(meta, locale, sections);
  return <>{children}</>;
}

/** The gallery is the site: every route uses the shared, DA-aware pages.
    The dark mode remains available as the alternate "instrument noir". */
function HomeGate() {
  return (
    <Page meta={PAGES.home}>
      <Home />
    </Page>
  );
}

function ProductGate() {
  return (
    <Page meta={PAGES.product}>
      <Product />
    </Page>
  );
}

function ModuleGate({ name }: { name: "world" | "flow" | "exit" | "fail" | "clean" | "offense" }) {
  return (
    <Page meta={PAGES[name]}>
      <MarketingModulePage name={name} />
    </Page>
  );
}

/** A route whose component already exists: the wrapper only adds its metadata. */
function gated(meta: PageMeta, element: React.ReactNode) {
  return <Page meta={meta}>{element}</Page>;
}

export function App() {
  const { t } = useI18n();
  useEffect(() => installHapticDelegation(), []);
  return (
    <Suspense fallback={<RouteFallback />}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-black"
      >
        {t("mkt.skip")}
      </a>
      <Routes>
        <Route element={<BrandLayout />}>
          <Route index element={<HomeGate />} />
          <Route path="product" element={<ProductGate />} />
          <Route path="world" element={<ModuleGate name="world" />} />
          <Route path="flow" element={<ModuleGate name="flow" />} />
          <Route path="exit" element={<ModuleGate name="exit" />} />
          <Route path="fail" element={<ModuleGate name="fail" />} />
          <Route path="clean" element={<ModuleGate name="clean" />} />
          <Route path="offense" element={<ModuleGate name="offense" />} />
          <Route path="pricing" element={gated(PAGES.pricing, <Pricing />)} />
          <Route path="welcome" element={<Welcome />} />
          <Route path="download" element={gated(PAGES.download, <DownloadPage />)} />
          <Route path="docs" element={gated(PAGES.docs, <Docs />)} />
          <Route path="changelog" element={gated(PAGES.changelog, <Changelog />)} />
          <Route path="security" element={gated(PAGES.security, <Security />)} />
          <Route path="forgot-password" element={gated(PAGES.forgotPassword, <ForgotPassword />)} />
          <Route path="reset-password" element={gated(PAGES.resetPassword, <ResetPassword />)} />
          <Route path="verify-email" element={gated(PAGES.verifyEmail, <VerifyEmail />)} />
          <Route path="support" element={gated(PAGES.support, <Support />)} />
          {/* Ancienne URL publique sans page propre : elle menait au 404. */}
          <Route path="legal" element={<Navigate to="/legal/terms" replace />} />
          <Route path="legal/terms" element={gated(PAGES.terms, <Terms />)} />
          <Route path="legal/notice" element={gated(PAGES.notice, <Notice />)} />
          <Route path="legal/sales" element={gated(PAGES.sales, <Sales />)} />
          <Route path="legal/privacy" element={gated(PAGES.privacy, <Privacy />)} />
          <Route path="legal/cookies" element={gated(PAGES.cookies, <Cookies />)} />
          <Route path="device" element={gated(PAGES.device, <DeviceApproval />)} />
          <Route path="*" element={gated(PAGES.notFound, <NotFound />)} />
        </Route>

        {/* Authenticated application. AppLayout redirects when there is no session. */}
        {/* Écrans d'authentification plein écran (composant modern-login-signup). */}
        <Route path="signin" element={gated(PAGES.signin, <Auth mode="in" />)} />
        {/* The two addresses people type by habit. */}
        <Route path="login" element={<Navigate to="/signin" replace />} />
        <Route path="register" element={<Navigate to="/signup" replace />} />
        <Route path="signup" element={gated(PAGES.signup, <Auth mode="up" />)} />

        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Overview />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:projectId" element={<ProjectDetail />} />
          <Route path="projects/:projectId/config" element={<ProjectConfigPage />} />
          <Route path="workspace" element={<WorkspacePage />} />
          <Route path="modules" element={<ModulesIndex />} />
          <Route path="scan" element={<ScanPage />} />
          <Route path="analyses" element={<AnalysesPage />} />
          <Route path="remediations" element={<RemediationsPage />} />
          <Route path="files" element={<FilesPage />} />
          <Route path="onboarding" element={<OnboardingPage />} />
          <Route path="funnel" element={<FunnelPage />} />
          <Route path="interact" element={<InteractPage />} />
          <Route path="start" element={<StartPage />} />
          <Route path="flow" element={<FlowStudioPage />} />
          <Route path="guide" element={<GuidePage />} />
          <Route path="modules/:module" element={<AppModulePage />} />
          <Route path="cli" element={<Cli />} />
          <Route path="cli/docs" element={<CliDocs />} />
          <Route path="terminal" element={<TerminalPage />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="billing" element={<Billing />} />
          <Route path="billing/checkout" element={<Checkout />} />
          <Route path="billing/receipt/:id" element={<ReceiptPage />} />
          <Route path="billing/checkout/return" element={<CheckoutReturn />} />
          <Route path="settings" element={<Settings />} />
          <Route path="ai" element={<AiChat />} />
          {/* The local console lives inside the assistant, not as a second AI section. */}
          <Route path="ai/local" element={<LocalAgent />} />
          <Route path="agent" element={<Navigate to="/app/ai/local" replace />} />
          {/* Anciennes URLs de l'espace de travail : redirection, plus de 404. */}
          <Route path="account" element={<Navigate to="/app/settings" replace />} />
          <Route path="local-agent" element={<Navigate to="/app/ai/local" replace />} />
          <Route path="admin" element={<Admin />} />
          <Route path="admin/emails" element={<AdminEmails />} />
          {/* Known app routes must not fall through to the marketing 404. */}
          <Route path="*" element={<AppNotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
