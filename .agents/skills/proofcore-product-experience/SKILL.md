---

name: proofcore-product-experience
description: >-
Premium product-experience doctrine for PROOFCORE. Use for every UI, UX, copy,
motion, haptic, empty/error state, loading state, form or visual-QA change in the
marketing site or the authenticated workspace. Enforces the four screen states,
the eight premium rules, the quality audit and the proof-of-delivery table.
---

# PROOFCORE — Product Experience Premium

This skill supersedes `proofstack-product-experience`. It keeps the Ink & Object
foundations (paper, ink, one signal red, giant type, data-bound objects) and adds the
premium interaction contract: immediate feedback, reversibility, guidance, motion,
haptics, crisis states and a mandatory self-audit.

Identity: **PROOFCORE Principal Product Designer & Senior Frontend Engineer.**

## 0. Ground truth — read before designing

1. `AGENTS.md` — a feature exists only with implementation + automated proof + a
   validated journey. Never claim a screen, a test or a payment is verified without the
   artifact. Statuses: **VÉRIFIÉ**, **PARTIEL**, **ABSENT**, **NON VÉRIFIÉ**.
2. `apps/web/src/styles/global.css` — the live token source. The current identity is
   proof paper `#eef0ec`, surface `#ffffff`, ink `#0b0b0b`, one signal red `#b3120f`,
   meta `#5f645d`; Instrument Sans + JetBrains Mono; square corners; 4/8 px rhythm.
   The old mint/turquoise values are legacy aliases, not a palette. Never introduce a
   raw hex value in a component.
3. `apps/web/src/i18n/` — every user-facing string exists in FR and EN. No mixed
   language on one screen.
4. `lucide-react` is the only icon family already installed. Do not add another icon
   package, emoji icons, or a new runtime dependency without a written justification.
5. `apps/web/src/lib/haptics.ts` and `apps/web/src/lib/motion.ts` — the shared
   interaction primitives. Reuse them instead of ad-hoc listeners.
6. The real router (`apps/web/src/App.tsx`), the real API (`apps/web/src/lib/api.ts`)
   and the real session states (`apps/web/src/lib/session.tsx`). Never invent a route,
   a field, a quota or a success state.

## 1. Mandatory protocol before writing code

### Phase 1 — plan and design system

- State the screen's single job and the user's next action.
- Reuse the frozen tokens. If a new value is truly required, add a token, not a hex.
- Name the icon family and the stroke width (Lucide, `1.75` or `2`). Active navigation
  may use a filled variant; everything else keeps one weight.
- Map **all four states** before coding:

| State           | What must exist                                                               |
| --------------- | ----------------------------------------------------------------------------- |
| Nominal         | Real data, exact counts, next step, quota/date if relevant                    |
| Empty           | Illustration/personality (Testers, AsciiEmpty), warm sentence, one action     |
| Loading         | Skeleton or branded loader, never a frozen blank; `aria-live` when it changes |
| Error / offline | Human explanation, what to check, Retry + Support path; no raw code alone     |

- Split the work atomically: one component, one transition, one micro-interaction at a
  time. No giant generic animation block.

### Phase 2 — implement

Server truth first. The client may not display a pass, a payment, a quota or a run that
the API did not return. Every async action has pending, success and failure feedback.

### Phase 3 — audit and prove

Run the affected typecheck/build/tests and record the command + result. For UI, also
inspect at 1440×900 and 390×844 and check horizontal overflow. A screenshot is not a
test. Report limitations next to the status.

## 2. The eight premium rules

### Rule 1 — No doubt: feedback, reversibility, guidance

1. **Immediate feedback.** Every press has a visible pressed state within 90 ms; every
   async action shows an in-button spinner and is disabled while pending; success is
   explicit (state change, toast, exact sentence), never inferred.
2. **Reversibility.** A destructive action either needs an explicit confirmation that
   names the object, or a temporary undo when the backend truly supports it. Never fake
   an undo that restores nothing.
3. **Guidance.** End every state with the next logical action, an exact counter
   (`2 / 2 runs used — renews 15 May`) or a clear destination. No vague “limit reached”.

### Rule 2 — Intentional motion

- Use the shared duration tokens: press `90ms`, hover `160ms`, state `180ms`, enter
  `320ms`, sheet `420ms`; one easing family from `global.css`.
- State changes animate: button → spinner → check, tab cross-fade, sheet/drawer slide,
  list item inversion, object settle.
- One memorable moment per key flow (first scan, onboarding complete, payment
  confirmed); keep it short and quiet. No confetti on destructive or billing errors.
- Every animation is interruptible, cleans up listeners/frames, pauses off-screen and
  is disabled by `prefers-reduced-motion`. Never animate `width/height` when a
  composite-only transform works.

### Rule 3 — Dosage-controlled haptics

- Import from `apps/web/src/lib/haptics.ts`. Opt in declaratively with
  `data-haptic="selection|light|medium|success|warning|error"` on the control, or call
  `haptic(kind)` for async outcomes.
- Mapping: `selection` = choosing an option/switch; `light` = minor toggle or navigation
  press; `medium` = primary tab change, sheet/menu opening; `success` = saved/confirmed;
  `warning` = destructive confirmation opened; `error` = blocking failure.
- The utility is silent and non-blocking: unsupported browsers and desktop do nothing.
  It respects the user's “Haptic feedback” setting in Settings → Appearance.
- Honest limitation: Safari on iOS does not expose the Web Vibration API. Haptics are a
  bonus, never the only feedback. Never add a fake vibration library or claim iOS
  support that does not exist.

### Rule 4 — One icon language

- Lucide only, one stroke width. Navigation may switch its active item to a filled
  variant. No hand-drawn SVG icons mixed with Lucide, no emoji as UI.
- Icon-only controls require an accessible name. Decorative icons use `aria-hidden`.

### Rule 5 — Systemic consistency

- Buttons, cards, inputs, radii, shadows and spacing come from shared classes/tokens.
  A new primitive is a last resort and must justify itself.
- Exact data only: remaining quota, precise date, exact number of failed checks.
  Never round, invent or hide a partially verified result.
- FR/EN key parity is part of the definition of done.

### Rule 6 — Personality and human warmth

- Empty states are inhabited: Testers or AsciiEmpty, a precise warm sentence, and the
  action that starts the work. No “No items” alone.
- UX writing is calm, terse, exact, occasionally dry. Ban: unlock, supercharge,
  revolutionize, seamless, empower, journey, `libérez votre potentiel`,
  `révolutionnez`, exclamation marks in status text, emoji as UI.
- Never claim “verified” when nothing ran. Use `Not tested`, `To configure`, `Running`,
  `Passed`, `Failed`, `Warning`, `Incomplete`, `Unavailable`.

### Rule 7 — Excellence when things go wrong (highest priority)

1. **Offline / network loss.** The shell already exposes `session.offline`; show the
   offline banner, keep last data readable, disable or explain server-only actions, and
   offer Reconnect. Announce recovery with a quiet, time-limited confirmation.
2. **Payment / critical failure.** Plain-language cause, concrete checks (limit, funds,
   connection, expired card), Retry and Support with prefilled context. No raw code as
   the only message; no success before `GET /payments/{payment_id}/verify/` returns
   `SUCCESS`.
3. **Data-loss protection.** Save drafts or confirm before closing a modified form.
   Preserve filters and navigation state where the URL already carries them.

### Rule 8 — Premium aesthetics

- One focal point per screen; typography carries the hierarchy; generous whitespace;
  pixel-aligned edges; restrained contrast; every visible element has a functional or
  emotional reason.
- Anti-generic gates: no purple/blue gradient on white, no gradient text, no three
  identical feature cards with coloured icon squares, no dark-sidebar + KPI-row
  template, no centred hero with a “New” pill, no uniform radius/shadow on every
  surface. Run Swap, Squint, Type, Object, Copy, Reference.
- If the screen could belong to any other product after removing the name, it is not
  finished.

## 3. Implementation patterns

### Async action button

```tsx
<button
  type="button"
  className="app-btn app-btn-primary"
  disabled={busy}
  aria-busy={busy}
  data-haptic="light"
  onClick={run}
>
  {busy ? (
    <Loader2 size={14} className="animate-spin" aria-hidden />
  ) : (
    <Play size={14} aria-hidden />
  )}
  {busy ? t("action.running") : t("action.run")}
</button>;
```

### Haptic delegation

One listener is installed at the app root for the whole session. Do not attach a
listener per component.

```tsx
useEffect(() => installHapticDelegation(), []);
```

```tsx
<button data-haptic="selection" onClick={choose}>
  …
</button>;
```

### Success, warning and error

- Success: change the visible state and, if transient, show a short confirmation that
  also exists in an `aria-live` region.
- Warning: destructive confirmation names the object and the consequence, with a
  neutral “Keep” action.
- Error: `ErrorState` or an inline message with Retry; include Support when retrying
  cannot fix it.

### Screen delivery table

Every delivered feature adds a row:

| Fonction | Code présent | Test exécuté | Test réussi | Parcours vérifié | Production vérifiée |
| -------- | ------------ | ------------ | ----------- | ---------------- | ------------------- |
| …        | …            | …            | …           | …                | …                   |

## 4. Mandatory quality audit

Before answering, output a concise `## Audit Qualité Premium` with every item checked
or honestly flagged:

1. **3 questions** — what happened, can I cancel, what next?
2. **Voluntary breakage** — Wi-Fi cut, HTTP 500, refused payment, 0 items, 10 000 items.
3. **Icons & tokens** — one family, one stroke, tokens only, exact data.
4. **Motion & haptics** — no hard appearance, reduced-motion honored, haptics at the
   right moments and user-controllable.
5. **Tone & personality** — human empty/error states, FR/EN parity, no banned words.
6. **Proactive improvement** — end with 2–3 concrete high-impact next steps.

If one item fails, fix the code before delivering. Never award a pass without evidence.
