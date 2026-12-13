import { describe, expect, it } from "vitest";
import { pageStructure } from "../src/checks.js";

/**
 * Les comptes affichés par la fenêtre d'analyse.
 *
 * Un compteur faux est pire qu'un compteur absent : il décrit une page que personne
 * n'a vue. Ces tests fixent les cas qui se trompent facilement — une image décorative
 * sans `alt`, un `alt` vide, une balise dans un commentaire — et le cas honnête d'une
 * page dessinée en JavaScript, qui répond zéro section.
 */

const PAGE = `<!doctype html>
<html lang="fr">
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <header><nav><a href="/">Accueil</a></nav></header>
    <main>
      <h1>Titre</h1>
      <section><h2>Une</h2><img src="/a.png" alt="Un texte" /></section>
      <section>
        <h2>Deux</h2>
        <img src="/spacer.gif" alt="" />
        <img src="/deco.png" aria-hidden="true" />
        <img src="/sans-alt.png" />
      </section>
      <form><label for="e">E-mail</label><input id="e" /><button>Envoyer</button></form>
    </main>
    <footer>Fin</footer>
  </body>
</html>`;

describe("pageStructure", () => {
  it("compte les sections et les repères du document", () => {
    const structure = pageStructure(PAGE, "du texte visible");
    expect(structure.landmarks).toEqual({
      main: 1,
      nav: 1,
      header: 1,
      footer: 1,
      aside: 0,
      article: 0,
      section: 2,
    });
    expect(structure.headings).toEqual({ h1: 1, h2: 2, h3: 0, h4: 0, h5: 0, h6: 0 });
  });

  it("compte un alt vide comme un alt, et ignore une image annoncée décorative", () => {
    const structure = pageStructure(PAGE, "du texte visible");
    // Quatre images : `a.png` (alt texte) et `spacer.gif` (alt vide, correct pour une
    // image décorative) en ont un ; `deco.png` est `aria-hidden` donc jamais annoncée ;
    // `sans-alt.png` n'a pas d'attribut du tout.
    expect(structure.images).toEqual({ total: 4, withAlt: 2 });
  });

  it("lit la mise à l'échelle sur un téléphone depuis la balise viewport", () => {
    const structure = pageStructure(PAGE, "du texte visible");
    expect(structure.viewport.declared).toBe(true);
    expect(structure.viewport.deviceWidth).toBe(true);
    expect(structure.viewport.zoomAllowed).toBe(true);
    expect(structure.doctype).toBe(true);
    expect(structure.lang).toBe("fr");
  });

  it("signale un zoom bloqué, qui est un défaut et non un réglage", () => {
    const structure = pageStructure(
      '<html><head><meta name="viewport" content="width=device-width, user-scalable=no"></head></html>',
      ""
    );
    expect(structure.viewport.zoomAllowed).toBe(false);
  });

  it("répond zéro section pour une page sans balises, sans inventer une structure", () => {
    const structure = pageStructure(
      "<html><body><script src='/app.js'></script></body></html>",
      ""
    );
    expect(structure.landmarks.section).toBe(0);
    expect(structure.headings.h1).toBe(0);
    expect(structure.viewport.declared).toBe(false);
    expect(structure.textLength).toBe(0);
  });

  it("compte les balises même en majuscules", () => {
    const structure = pageStructure("<HTML><BODY><MAIN><H1>x</H1></MAIN></BODY></HTML>", "x");
    expect(structure.landmarks.main).toBe(1);
    expect(structure.headings.h1).toBe(1);
  });
});
