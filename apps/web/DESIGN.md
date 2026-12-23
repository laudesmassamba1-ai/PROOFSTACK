---
world: "High-End Reliability (Mission Control)"
palette:
  background: "#050505"
  surface: "#0A0A0A"
  border: "#1F1F1F"
  accent: "#FF3333"
  text: "#FFFFFF"
  meta: "#888888"
typography:
  headings: "Instrument Sans (Narrow, Tight tracking)"
  body: "Instrument Sans (Normal)"
  mono: "JetBrains Mono"
---

# PROOFCORE Visual World: Mission Control

## Principles
1. **Precision First**: Every pixel must feel intentional. No "fuzziness". Borders are thin (1px), shadows are rare and sharp.
2. **High-Contrast Reliability**: The background is deep black (#050505), reflecting a stable, focused environment. The primary "Signal" is Red (#FF3333), used only for critical information and verification results.
3. **Cinematic Motion**: Elements enter with authority. Staggered reveals, smooth layout shifts, and high-frequency micro-interactions.
4. **The Grid**: The interface is built on a rigid grid system, referencing industrial control panels.

## Components
- **Bento Grids**: Used for feature highlights, combining density with clarity.
- **Glass Surfaces**: Subtle semi-transparent overlays for modals and popovers.
- **Precision Lines**: Animated SVG paths representing data flow and connectivity.
- **Dynamic Data Visualization**: Real-time charts that feel like live telemetry.

## Motion
- **Arrival**: Sections emerge from the dark using a 0.8s spring with a slight scale-up (0.98 -> 1.0).
- **Stagger**: List items and grid cells stagger their appearance (30ms intervals).
- **Interactive**: Buttons have a fast, tactile response on press (haptic-like feedback).
