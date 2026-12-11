# Workspace visual audit

Audit of the authenticated PROOFCORE workspace after the Ink & Object redesign.
Screenshots are in `docs/design/screenshots/`.

## Before

The shell was a conventional SaaS dashboard: permanent dark sidebar, white content,
four KPI cards and a bar chart. The brand particle system was a separate marketing
surface. Mobile reduced the same structure rather than composing for the screen. The
workspace did not share the reference DNA of paper, giant type, one tangible object and
small ink characters.

## After — pass 1

First captured screens:

- `dashboard.png` — paper frame, top navigation, state headline, three module objects; final capture reads “P ROOFSTACK” as one wordmark.
- `dashboard-mobile.png` — same content at 390×844.
- `module-world.png` — WORLD workbench with orbit object and evidence table.
- `command-palette.png` — `Ctrl/Cmd+K` palette.
- `cli-onboarding.png` — CLI setup.
- `projects.png`, `billing.png`, `settings.png`, `project-detail.png`.

Findings from pass 1 and fixes:

| Finding                                       | Decision                                                                                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Headline wrapped “À” alone at 390px           | Reduced mobile display scale and removed the narrow max-width; now breaks as “2 ÉCHEC(S)” / “À EXAMINER.”                              |
| Command palette opened at the top-left        | Native dialog reset the UA margin; added `position: fixed; inset: 0; margin: auto` and a max-height.                                   |
| Status words stayed English in a French shell | `StatusBadge` now reads the centralized workspace dictionary; `FAILED` → `Échec`, `PARTIAL` → `Partiel`.                               |
| Relative dates stayed English                 | `format.ts` follows the selected locale via `Intl.RelativeTimeFormat`; “9 min ago” → “il y a 9 minutes”.                               |
| Lockup read “PPROOFCORE”                      | The text beside the P mark is now “ROOFSTACK”; `Wordmark` and the animated hero follow the same rule. The logo itself was not changed. |
| The old KPI row and line chart remained       | Removed from Overview. Module totals are read from the latest run; no trend is inferred.                                               |

## After — pass 2 and 3

Re-captured after each fix. No console or page errors were emitted by the capture
script. The final browser checks covered:

| Viewport  | Routes checked                                    | Horizontal overflow |
| --------- | ------------------------------------------------- | ------------------- |
| 1920×1080 | Overview, Projects, WORLD, CLI, Billing, Settings | 0                   |
| 1440×900  | same                                              | 0                   |
| 1366×768  | same                                              | 0                   |
| 1024×768  | same                                              | 0                   |
| 768×1024  | same                                              | 0                   |
| 390×844   | same                                              | 0                   |
| 375×812   | same                                              | 0                   |

The matrix is 42 route/viewport combinations. Each result was checked for
`document.scrollWidth - innerWidth` and that the display headline’s right edge did not
cross the viewport. `FAILURES=0`.

## The six anti-generic tests

1. **Swap** — the state headline, WORLD/FLOW/EXIT objects and project facts are specific
   to a verification product. A generic SaaS name would not fit the copy.
2. **Squint** — Overview has one focal point: the state headline; module objects are
   the second read.
3. **Type** — display type is the main visual on Overview and module headers, not a
   card label.
4. **Object** — object element counts come from the latest run’s real `passed`,
   `failed` and `total`; no run leaves the object matte, and the text says “not tested”.
5. **Copy** — headline and support line derive from real project/run/finding state;
   counts are not invented.
6. **Reference** — the frame, type weight, material objects and Testers share the
   references’ confidence without copying their compositions.

## Accessibility and motion

- Focus-visible uses the turquoise token; dialog and mobile sheet are keyboard-operable.
- Mobile sheet traps Tab and closes on Escape.
- Objects expose an accessible label with the real passed/failed counts.
- `prefers-reduced-motion` disables orbit rotation, Tester sway, stack settle and sheet
  animation; all state remains readable.
- No WebGL, no new runtime UI dependency; Bricolage Grotesque and the existing Geist /
  JetBrains Mono fonts are self-hosted.
- Route-level code splitting separates marketing, docs, workspace and admin. The
  workspace shell and pages are loaded lazily.

## Premium interaction pass — 2026-12-09

The doctrine now lives in `.agents/skills/proofcore-product-experience/SKILL.md`
(installed; the old `proofstack-product-experience` entry points to it). It keeps the
Ink & Object foundations and adds the feedback / reversibility / crisis-state contract.

Delivered in this pass:

| Fonction                                 | Code présent                                                                                                   | Test exécuté                                                            | Test réussi                                        | Parcours vérifié                                                                                                                                         | Production vérifiée |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Haptiques (délégation globale + réglage) | Oui — `lib/haptics.ts`, `App.tsx`, `Settings.tsx`, `Billing.tsx`, `ui.tsx`                                     | Oui — `haptics.test.ts` (5 cas) + `account.test.ts` (2 cas préférences) | Oui                                                | Partiel — web/desktop et mobile ; Safari iOS n'expose pas la Vibration API (NON VÉRIFIÉ sur iOS)                                                         | Non                 |
| Réglage haptique synchronisé au compte   | Oui — migration `0028`, `users.haptics_enabled`, `PATCH /api/account/preferences`, `session.tsx`               | Oui — `account.test.ts` + `premium-interactions.spec.ts`                | Oui — 2/2 API et 4/4 Playwright (desktop + mobile) | Oui — deux contextes navigateur sans localStorage partagé ; desktop + mobile                                                                             | Non                 |
| Retour de reconnexion                    | Oui — `lib/reconnect.ts`, `lib/useReconnectNotice.ts`, `AppLayout.tsx`                                         | Oui — `reconnect.test.ts` (2 cas) + `premium-interactions.spec.ts`      | Oui — 7/7 unitaires et 4/4 Playwright              | Oui — coupure réseau réelle (`context.setOffline`), bannière hors-ligne, absence de faux « de nouveau en ligne », reconnexion réussie ; desktop + mobile | Non                 |
| Navigation mobile et composer à 320 px   | Oui — `AppLayout.tsx` (deux déclencheurs « Menu » légitimes), `global.css` (budget restant masqué sous 360 px) | Oui — `app-mobile.spec.ts` (3 cas)                                      | Oui — 3/3 mobile                                   | Oui — menu haut, catalogue d'outils à 320 px, parcours d'analyse en français                                                                             | Non                 |

Evidence, commands run on 2026-12-09:

- `pnpm vitest run apps/web/src/lib/haptics.test.ts apps/web/src/lib/reconnect.test.ts` → 2 files, 7 tests passed.
- `pnpm vitest run apps/api/test/account.test.ts` → 14 tests passed, including the two
  account-preference cases (default on, persisted across `/api/auth/session`, strict
  body, unauthenticated refusal).
- `pnpm exec playwright test --config tests/playwright.config.ts tests/e2e/premium-interactions.spec.ts --project=desktop` → 2/2.
- `pnpm exec playwright test --config tests/playwright.config.ts tests/e2e/premium-interactions.spec.ts --project=mobile` → 2/2.
- `pnpm exec playwright test --config tests/playwright.config.ts tests/e2e/app-mobile.spec.ts --project=mobile` → 3/3 (51 s) after scoping the topbar “Menu” trigger and letting the 320 px composer keep separate tool/send tap targets.
- `pnpm exec playwright test --config tests/playwright.config.ts tests/e2e/viewports.spec.ts tests/e2e/journey.spec.ts --grep "every supported viewport|no page logs a console error" --project=desktop` → 2/2 (4.9 min); the 13-width × 7-route sweep passes in 5.2 min.
- `pnpm test:e2e` → **55 passed, 5 skipped, 0 failed** (24.0 min), desktop and mobile. The five skips are deliberate: three desktop runs of phone-only tests, the mobile accessibility run, and the mobile viewport sweep.
- `pnpm --filter @proofcore/web build` → `tsc --noEmit` + Vite build passed.
- `pnpm --filter @proofcore/api typecheck` → passed.
- `pnpm test` → 119 files, 1185 tests passed (202.78 s).
- `pnpm exec biome check <16 touched files>` → clean.
- `pnpm lint` → still fails on 419 pre-existing diagnostics in tracked third-party `.agents/skills` documents; none of the files touched by this pass is implicated. Recorded as a known repository-level limit, not hidden.

Interaction contract applied: `data-haptic="light|medium|selection|warning"` on shell
navigation, onboarding choices, project tabs, destructive confirmations, billing
refresh/plan/checkout/retry actions and the shared error retry; `haptic("success")` only
after onboarding completion and real offline→online recovery; the online banner is
`aria-live="polite"` and disappears after 4 s; haptics can be turned off in Settings →
Appearance, and that choice now follows the account. The Settings write is pessimistic:
the button flips only after the API confirms, and a failed write leaves the previous
value with an explicit inline error. Tokens remain paper/ink/signal red; the
`--turquoise` name is a legacy alias of ink, so the old “turquoise focus” wording above
is superseded.

The mobile sweep also repaired two concrete defects. Both a topbar trigger and the
tabbar entry announce “Menu”; the journey tests now scope to the banner instead of
matching both at once. At 320 px the composer’s remaining-token text no longer slides the
tool buttons under the send button: below 360 px only that duplicated number is hidden,
while the gauge and its `aria-valuetext` stay. `app-mobile.spec.ts` exercises both at
320–390 px.

## Overview stacks and haptics availability — 2026-12-10

The overview no longer unfolds its card piles. The `expandable` behaviour added in
the previous pass swallowed the link click and its dealt-row animation was judged
jerky. It has been removed from `CardStack`; the top module card is now a normal link
that opens `/app/modules/:id`, and a visible hint states “click the top card to open
its page, drag to see the others”. On phones the two decks are not mounted at all:
the four facts render as a 2×2 `.kpi-grid`, and the six modules as the existing
`.app-module-list`. `narrowDeck` now follows a `matchMedia` listener, so resizing or
rotating switches layout instead of freezing the width read at mount.

`hapticsSupported()` now gates the vibration call and drives an honest Settings
message. A browser without `navigator.vibrate` (desktop without support, iOS Safari)
sees “This device does not expose haptic feedback…”; the account preference stays
editable and is still saved for the person's other devices.

| Fonction                                | Code présent                                                          | Test exécuté                                            | Test réussi                                  | Parcours vérifié                                                                                               | Production vérifiée |
| --------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------- |
| Pile de modules — clic direct (desktop) | Oui — `CardStack.tsx` (expansion retirée), `Overview.tsx`             | Oui — `journey.spec.ts` (clic sur la carte du dessus)   | Oui — 1/1 desktop ciblé, puis suite complète | Oui — un clic ouvre `/app/modules/:id` ; la pile ne s'ouvre plus                                               | Non                 |
| Aperçu mobile sans piles                | Oui — `Overview.tsx` (`.kpi-grid` + `.app-module-list`), `global.css` | Oui — `app-mobile.spec.ts`                              | Oui — 1/1 mobile ciblé, puis suite complète  | Oui — 4 faits en grille 2×2, 6 modules en liste, aucune pile montée à 390 px                                   | Non                 |
| Haptiques indisponibles annoncées       | Oui — `lib/haptics.ts`, `Settings.tsx`                                | Oui — `haptics.test.ts`, `premium-interactions.spec.ts` | Oui — 6/6 unitaires et 6/6 Playwright        | Oui — appareil simulé sans `navigator.vibrate` : message explicite, réglage conservé pour les autres appareils | Non                 |

Evidence, commands run on 2026-12-10:

- `pnpm exec playwright test --config tests/playwright.config.ts tests/e2e/journey.spec.ts tests/e2e/app-mobile.spec.ts --grep "top module card opens|mobile menu opens" --reporter=list` → 2 passed, 2 skipped (34.9 s); the skips are the wrong project for each test.
- `pnpm exec playwright test --config tests/playwright.config.ts tests/e2e/premium-interactions.spec.ts --reporter=list` → 6/6 (2.8 min), desktop + mobile, including the device without `navigator.vibrate`.
- `pnpm test:e2e` → **58 passed, 6 skipped, 0 failed** (18.4 min), desktop + mobile. Skips: three desktop runs of phone-only tests, the desktop run of the desktop-only click test, the mobile accessibility run and the mobile viewport sweep.
- `pnpm test` → **119 files, 1186 tests passed** (155.57 s). A first run hit one external `api.github.com` connect timeout in `read-repo.test.ts`; the isolated rerun passed 5/5 and the final full run is clean. No assertion was changed.
- `pnpm --filter @proofcore/web build` → `tsc --noEmit` + Vite build passed.
- `pnpm --filter @proofcore/api typecheck` → passed.
- `pnpm exec biome check` on the 9 touched source/test files → clean; `git diff --check` → clean.

## Deck controls, compact token popover and locale split — 2026-12-10 (second pass)

The desktop module deck now has visible previous/next controls and a live position
counter (“01 / 06 · WORLD”). The deck itself can still be dragged, but a mouse user no
longer has to discover that gesture to reach all six modules. The controls disable
themselves while a card is flying to the back, so a fast double-click cannot fight
the animation. “Previous” from the first card wraps to the last.

Under 360 px the assistant no longer simply hides its remaining-token number. The
inline count becomes a compact chevron button that opens the same value in a popover;
Escape and an outside pointer close it. The gauge and its `aria-valuetext` are
unchanged, and the tool row keeps its room.

The global i18n chunk no longer carries zod. `normalizeUiLocale` lived in
`contracts/src/i18n.ts`, beside the WORLD locale-profile schemas, so the web shell
imported the whole contract barrel and bundled the validation library on every page.
The UI-locale primitives now live in `contracts/src/ui-locale.ts` (re-exported from
the old module), with a dedicated `@proofcore/contracts/ui-locale` export used by the
web provider. The initial JS chunk went from 42.92 kB + a 347.79 kB i18n chunk to a
single 179.77 kB entry chunk; zod is now only in `dist-DLeZwTxb.js` (111.82 kB),
loaded by the routes that actually validate schemas. Gzip on the initial pair fell
from about 118.5 kB to 58.3 kB. This also confirms there is no Spanish UI locale:
`UI_LOCALES` is `["en", "fr"]`, and the `es-*.js` asset is pdf-lib's ES build, already
loaded only when the user asks for a PDF.

| Fonction                                                   | Code présent                                                                           | Test exécuté                                                      | Test réussi                          | Parcours vérifié                                                                                                      | Production vérifiée |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Contrôles précédent/suivant et position de la pile modules | Oui — `CardStack.tsx` (`bringToFront`, `controlsRef`, `onBusyChange`), `Overview.tsx`  | Oui — `journey.spec.ts` (1 cas desktop)                           | Oui — 1/1 ciblé, puis suite complète | Oui — next → 02/06 FLOW, prev → 01/06 WORLD, prev depuis le début → 06/06 OFFENSE ; la carte du dessus ouvre sa fiche | Non                 |
| Compteur de jetons dépliable sous 360 px                   | Oui — `AiChat.tsx`, `global.css`                                                       | Oui — `app-mobile.spec.ts` (1 cas à 320 px)                       | Oui — 1/1 ciblé, puis suite complète | Oui — le bouton ouvre « reste N », Échap le ferme ; aucun débordement horizontal                                      | Non                 |
| Contrat i18n séparé du schéma WORLD                        | Oui — `packages/contracts/src/ui-locale.ts`, export map, `apps/web/src/i18n/index.tsx` | Oui — `packages/contracts/test/ui-locale.test.ts` (3 cas) + build | Oui — 3/3 et build                   | Oui — l'écran de langue FR/EN fonctionne dans la suite E2E ; zod n'est plus dans le chunk initial                     | Non                 |

Evidence, commands run on 2026-12-10 after the second pass:

- `pnpm exec playwright test --config tests/playwright.config.ts tests/e2e/journey.spec.ts tests/e2e/app-mobile.spec.ts --grep "module deck steps|assistant fits" --reporter=list` → 2 passed, 2 skipped (1.3 min); the skips are the wrong project for each test.
- `pnpm test:e2e` → **59 passed, 7 skipped, 0 failed** (21.7 min), desktop + mobile. This supersedes the 58/6 run above: the two added tests are the deck controls and the 320 px token popover; the extra skip is the mobile run of the desktop-only deck test.
- `pnpm test` → **120 files, 1189 tests passed** (196.07 s), including the three new UI-locale cases.
- `pnpm --filter @proofcore/contracts build` → passed; `pnpm --filter @proofcore/web build` → `tsc --noEmit` + Vite build passed. The initial `index` chunk is 179.77 kB (58.27 kB gzip); zod lives only in `dist-DLeZwTxb.js` (111.82 kB), pulled by the routes that need it.
- `pnpm --filter @proofcore/api typecheck` and `pnpm --filter @proofcore/web typecheck` → passed.
- `pnpm exec biome check` on the touched sources/tests → clean; `git diff --check` → clean.

## Remaining limits

- The creator operations console (`/app/admin`) remains English-only operational copy.
  Every customer workspace screen — shell, Overview, Projects, WORLD/FLOW/EXIT, CLI,
  Billing and Settings — follows the FR/EN switch, including nested actions, tables,
  empty states and confirmations.
- The screenshots are representative, not an automated visual-regression suite.
- On desktop the module deck still shows one face at a time. The visible previous/next
  controls and the 01–06 counter now reach every module without the drag gesture; the
  hidden cards themselves are not separate click targets. The goal remains a direct,
  predictable click on the top card, not a second expansion animation.
- The build still warns about route-level chunks over 500 kB (Auth, 535 kB) and the
  on-demand PDF chunks (`es` 420 kB, `pdf` 444 kB, worker 1.27 MB). They are lazy:
  they are not part of the initial HTML payload.
- Safari iOS does not expose the Vibration API: haptics are **NON VÉRIFIÉES sur iOS**
  and cannot be proven by a browser test there. Settings now says the device has no
  haptics instead of silently accepting the switch, but the physical effect itself is
  still unverified on iOS.
- `pnpm lint` still reports the 419 pre-existing diagnostics described above; the pass
  did not add one and did not weaken the rule set to hide them.
- No production deployment or production payment was verified for this pass.
- Browser testing was performed against the local API with a real session and sandbox
  checkout. No production SasPay transaction was executed.
- The audit did not test every hover, focus and screen-reader announcement; it verifies
  layout, copy, primary interactions and reduced motion.
