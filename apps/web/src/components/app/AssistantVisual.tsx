import { useMemo } from "react";

/**
 * Ce que l'assistant a dessiné.
 *
 * Trois formes, une seule règle : le visuel est déjà du balisage produit par le serveur
 * (`ai-visuals.ts`), et il est rendu tel quel. On ne le reconstruit pas ici, sinon deux
 * implémentations divergeraient et le graphe du chat ne serait plus le graphe du rapport.
 *
 * Le SVG vient du serveur, donc il est traité comme une donnée : il est injecté dans un
 * conteneur dont le style est verrouillé, et jamais dans un contexte qui exécuterait du
 * script. Un graphe est une image, pas un programme.
 */

export interface AssistantVisual {
  kind: "svg" | "table" | "layout";
  title?: string;
  svg?: string;
  html?: string;
}

export function AssistantVisualView({ visual, fr }: { visual: AssistantVisual; fr: boolean }) {
  // Le SVG est une chaîne : on la rend via un data-URI d'image, ce qui interdit
  // l'exécution de tout script qu'elle contiendrait. Un graphe n'a pas besoin de JS.
  const source = useMemo(() => {
    if (visual.kind !== "svg" || !visual.svg) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(visual.svg)}`;
  }, [visual.kind, visual.svg]);

  if (visual.kind === "svg" && source) {
    return (
      <figure className="chat-visual">
        <img
          src={source}
          alt={visual.title ?? (fr ? "Graphe" : "Chart")}
          className="chat-visual-chart"
          loading="lazy"
          decoding="async"
        />
        {visual.title ? <figcaption>{visual.title}</figcaption> : null}
      </figure>
    );
  }

  if ((visual.kind === "table" || visual.kind === "layout") && visual.html) {
    // Le balisage est produit par `renderTable` / `renderLayout`, qui échappent chaque
    // valeur. Il ne contient que des balises de structure : table, section, h3, p.
    return (
      <div
        className="chat-visual"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: server-escaped structural markup
        dangerouslySetInnerHTML={{ __html: visual.html }}
      />
    );
  }

  return null;
}
