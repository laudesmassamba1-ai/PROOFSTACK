import { describe, expect, it } from "vitest";
import { renderChart, renderLayout, renderTable } from "../src/ai-visuals.js";

describe("les visuels de l'assistant", () => {
  it("trace un graphe en barres, en SVG, avec les valeurs réelles", () => {
    const { svg, note } = renderChart({
      kind: "bar",
      title: "Contrôles par module",
      unit: " contrôles",
      series: [
        { label: "FAIL", value: 12, tone: "red" },
        { label: "CLEAN", value: 30 },
      ],
    });
    expect(note).toBeNull();
    expect(svg).toContain("<svg");
    expect(svg).toContain("FAIL");
    expect(svg).toContain("30");
    // La charte : un seul rouge, l'encre pour le reste.
    expect(svg).toContain("#B3120F");
    expect(svg).toContain("#0B0B0B");
    // Aucun dégradé, aucune ombre.
    expect(svg).not.toContain("gradient");
    expect(svg).not.toContain("filter");
  });

  it("trace une ligne et un anneau sans sortir de la charte", () => {
    const series = [
      { label: "lun", value: 3 },
      { label: "mar", value: 8 },
      { label: "mer", value: 5 },
    ];
    for (const kind of ["line", "donut"] as const) {
      const { svg } = renderChart({ kind, title: "Progression", series });
      expect(svg).toContain("<svg");
      expect(svg).not.toContain("gradient");
    }
  });

  it("refuse de dessiner une série vide au lieu de mentir", () => {
    const { svg, note } = renderChart({ kind: "bar", title: "Rien", series: [] });
    expect(svg).toBeNull();
    expect(note).toMatch(/vide/i);
  });

  it("échappe le contenu d'un tableau", () => {
    const html = renderTable({
      title: "Comparaison",
      columns: ["Module", "Score"],
      rows: [["<script>alert(1)</script>", 42]],
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("42");
  });

  it("met en page des blocs titrés, sans balise non fermée", () => {
    const html = renderLayout({
      title: "Plan",
      blocks: [
        { heading: "D'abord", body: "Corriger le formulaire." },
        { heading: "Ensuite", body: "Relancer l'audit." },
      ],
    });
    expect(html).toContain("ai-layout");
    expect(html).toContain("D'abord");
    // Chaque <p> ouvert est fermé : un balisage cassé casserait la page entière.
    expect((html.match(/<p>/g) ?? []).length).toBe((html.match(/<\/p>/g) ?? []).length);
  });
});
