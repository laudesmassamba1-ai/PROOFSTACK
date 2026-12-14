# Outils réellement installés

| Nom                                            | Source                             | Version      | Utilité                                      | État                                             |
| ---------------------------------------------- | ---------------------------------- | ------------ | -------------------------------------------- | ------------------------------------------------ |
| Playwright MCP                                 | microsoft/playwright-mcp           | 0.0.87       | Navigation, captures, console                | Connecté                                         |
| Chrome DevTools MCP                            | ChromeDevTools/chrome-devtools-mcp | 1.16.0       | Traces de performance                        | Connecté                                         |
| Context7 MCP                                   | upstash/context7                   | 4.9.9        | Documentation à jour                         | Connecté, sans compte                            |
| shadcn MCP                                     | shadcn-ui/ui                       | 4.24.1       | Composants de référence                      | Connecté                                         |
| gitleaks                                       | gitleaks/gitleaks                  | 8.30.1       | Secrets dans l'historique                    | `~/.cache/proofcore-refonte/bin`, somme vérifiée |
| osv-scanner                                    | google/osv-scanner                 | 2.7.1        | Failles des dépendances                      | idem                                             |
| Lighthouse                                     | GoogleChrome/lighthouse            | 13.8.0       | Performance                                  | À la demande, via npx                            |
| knip                                           | webpro-nl/knip                     | 6.56.0       | Code mort                                    | À la demande, via npx                            |
| gh                                             | GitHub                             | déjà présent | CI, PR                                       | Connecté                                         |
| frontend-design, webapp-testing, skill-creator | anthropics/skills                  | `c82f95b`    | Direction visuelle, tests, création de skill | Copiés dans `~/.claude/skills` après lecture     |
| Impeccable et skills d'animation               | déjà présents                      | —            | Audit et finition                            | Conservés                                        |

Les quatre MCP sont enregistrés en portée locale, hors du dépôt. Aucun n'a demandé de compte ni de carte.

Non installés : `@axe-core/playwright` (`axe-core` est déjà dans le dépôt et suffit) et Vercel MCP
(proofcore.online est servi par nginx). Le MCP Cloudflare attend une connexion, voir JOURNAL.md.
