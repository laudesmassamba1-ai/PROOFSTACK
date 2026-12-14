# Outils de la refonte

Relevé du 14 décembre 2026 sur la machine de développement.

| Outil                                 | État                                     | Usage                                                   |
| ------------------------------------- | ---------------------------------------- | ------------------------------------------------------- |
| Playwright (paquet du dépôt)          | disponible                               | captures 1440, 768, 390 et parcours                     |
| axe-core (paquet du dépôt)            | disponible                               | accessibilité, WCAG 2.2 AA                              |
| Biome, TypeScript, Vitest             | disponibles                              | portes de qualité                                       |
| GSAP, Sonner, cmdk, React Three Fiber | ajoutés à `apps/web`                     | défilement, notifications, commandes, 3D                |
| MCP shadcn                            | aucun outil exposé pendant cette session | composants écrits à la main, sur les conventions shadcn |
| MCP Playwright                        | remplacé par le paquet Playwright        | mêmes captures, par script                              |

GSAP sert déjà à l'accueil. Sonner, cmdk et React Three Fiber sont installés mais pas encore utilisés.
