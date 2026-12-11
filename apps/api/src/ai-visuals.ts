/**
 * Les outils visuels de l'assistant.
 *
 * L'assistant savait lire un site, lancer un audit et écrire un correctif, mais il ne
 * savait pas *montrer*. Une personne qui demande « où part mon argent » ou « compare ces
 * deux audits » recevait un paragraphe ; elle mérite un graphe.
 *
 * Trois principes, et ils tiennent tout le module :
 *
 *   1. **Du SVG, pas une image.** Un graphe en SVG est du texte : il se relit, se
 *      corrige, se copie dans un rapport, et il pèse quelques kilo-octets. Aucune
 *      bibliothèque de tracé n'est nécessaire, donc rien à installer et rien qui casse.
 *   2. **La charte du produit.** Encre, papier, un seul rouge, angles droits, aucune
 *      ombre, aucun dégradé. Un graphe de l'assistant doit ressembler à l'app, sinon il
 *      a l'air collé.
 *   3. **Les données d'abord.** Aucune valeur inventée : si la série est vide, le graphe
 *      le dit au lieu de dessiner une jolie ligne plate.
 */

export type ChartKind = "bar" | "line" | "donut";

export interface ChartSeries {
  label: string;
  value: number;
  /** Rouge pour ce qui alerte, encre pour le reste. Jamais une troisième couleur. */
  tone?: "ink" | "red" | "muted";
}

export interface ChartInput {
  kind: ChartKind;
  title: string;
  /** Une phrase, sous le titre. Facultative. */
  caption?: string;
  series: ChartSeries[];
  /** Unité affichée après chaque valeur : « € », « % », « contrôles ». */
  unit?: string;
}

const INK = "#0B0B0B";
const WHITE = "#FFFFFF";
const RED = "#B3120F";
const MUTED = "#6E6558";
const RULE = "#D8D0C2";

const TONE: Record<string, string> = { ink: INK, red: RED, muted: MUTED };

/** Un nombre lisible : 1 234, pas 1234. Point décimal français. */
function fr(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(value);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Un graphe en barres horizontales.
 *
 * Horizontal et non vertical : les libellés se lisent sans tourner la tête, et un nom
 * long ne casse pas la mise en page. C'est le seul choix qui tienne avec des libellés
 * français (« Logiciels de gestion », « Sites vitrines »).
 */
function barChart(input: ChartInput): string {
  const rows = input.series.slice(0, 12);
  const rowHeight = 34;
  const labelWidth = 168;
  const valueWidth = 74;
  const width = 640;
  const plotWidth = width - labelWidth - valueWidth;
  const height = rows.length * rowHeight + 16;
  const max = Math.max(...rows.map((row) => Math.abs(row.value)), 1);

  const bars = rows
    .map((row, index) => {
      const y = index * rowHeight + 8;
      const barWidth = Math.max(2, (Math.abs(row.value) / max) * plotWidth);
      const fill = TONE[row.tone ?? "ink"] ?? INK;
      return `
    <text x="0" y="${y + 15}" font-family="Inter, sans-serif" font-size="12" fill="${INK}">${escapeXml(
      row.label.slice(0, 26)
    )}</text>
    <rect x="${labelWidth}" y="${y + 4}" width="${plotWidth}" height="14" fill="${RULE}" opacity="0.35"/>
    <rect x="${labelWidth}" y="${y + 4}" width="${barWidth.toFixed(1)}" height="14" fill="${fill}"/>
    <text x="${width}" y="${y + 15}" text-anchor="end" font-family="'JetBrains Mono', monospace" font-size="11" fill="${INK}">${fr(
      row.value
    )}${escapeXml(input.unit ?? "")}</text>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(
    input.title
  )}">
  <rect width="${width}" height="${height}" fill="${WHITE}"/>
  ${bars}
</svg>`;
}

/** Un graphe en ligne : la progression d'une série dans l'ordre donné. */
function lineChart(input: ChartInput): string {
  const points = input.series.slice(0, 60);
  const width = 640;
  const height = 240;
  const padX = 44;
  const padY = 28;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const max = Math.max(...points.map((point) => point.value), 1);
  const min = Math.min(...points.map((point) => point.value), 0);
  const span = max - min || 1;

  const coords = points.map((point, index) => {
    const x = padX + (points.length === 1 ? plotW / 2 : (index / (points.length - 1)) * plotW);
    const y = padY + plotH - ((point.value - min) / span) * plotH;
    return { x, y, point };
  });

  const path = coords
    .map((coord, index) => `${index === 0 ? "M" : "L"}${coord.x.toFixed(1)},${coord.y.toFixed(1)}`)
    .join(" ");
  const dots = coords
    .map(
      (coord) =>
        `<circle cx="${coord.x.toFixed(1)}" cy="${coord.y.toFixed(1)}" r="3" fill="${
          TONE[coord.point.tone ?? "ink"] ?? INK
        }"/>`
    )
    .join("");
  const labels = coords
    .filter((_, index) => index % Math.ceil(coords.length / 6) === 0)
    .map(
      (coord) =>
        `<text x="${coord.x.toFixed(1)}" y="${height - 6}" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="9" fill="${MUTED}">${escapeXml(
          coord.point.label.slice(0, 10)
        )}</text>`
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(
    input.title
  )}">
  <rect width="${width}" height="${height}" fill="${WHITE}"/>
  <line x1="${padX}" y1="${height - padY}" x2="${width - padX}" y2="${height - padY}" stroke="${INK}" stroke-width="1"/>
  <line x1="${padX}" y1="${padY}" x2="${padX}" y2="${height - padY}" stroke="${INK}" stroke-width="1"/>
  <path d="${path}" fill="none" stroke="${INK}" stroke-width="2"/>
  ${dots}
  ${labels}
  <text x="${padX}" y="16" font-family="'JetBrains Mono', monospace" font-size="9" fill="${MUTED}">${fr(
    max
  )}${escapeXml(input.unit ?? "")}</text>
</svg>`;
}

/** Un anneau : la part de chaque élément dans un total. */
function donutChart(input: ChartInput): string {
  const rows = input.series.slice(0, 8);
  const total = rows.reduce((sum, row) => sum + Math.abs(row.value), 0);
  const size = 220;
  const radius = 84;
  const stroke = 26;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const arcs = rows
    .map((row) => {
      const share = total === 0 ? 0 : Math.abs(row.value) / total;
      const dash = share * circumference;
      const arc = `<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="${
        TONE[row.tone ?? "ink"] ?? INK
      }" stroke-width="${stroke}" stroke-dasharray="${dash.toFixed(1)} ${(
        circumference - dash
      ).toFixed(
        1
      )}" stroke-dashoffset="${(-offset).toFixed(1)}" transform="rotate(-90 ${center} ${center})"/>`;
      offset += dash;
      return arc;
    })
    .join("");

  const legend = rows
    .map(
      (row, index) =>
        `<rect x="0" y="${index * 22}" width="10" height="10" fill="${
          TONE[row.tone ?? "ink"] ?? INK
        }"/><text x="18" y="${index * 22 + 9}" font-family="Inter, sans-serif" font-size="11" fill="${INK}">${escapeXml(
          row.label.slice(0, 22)
        )} — ${fr(row.value)}${escapeXml(input.unit ?? "")}</text>`
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 220" width="420" height="220" role="img" aria-label="${escapeXml(
    input.title
  )}">
  <rect width="420" height="220" fill="${WHITE}"/>
  ${arcs}
  <text x="${center}" y="${center + 4}" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="14" fill="${INK}">${fr(
    total
  )}</text>
  <g transform="translate(240 60)">${legend}</g>
</svg>`;
}

/**
 * Rend un graphe.
 *
 * Une série vide n'est pas un graphe vide : c'est une réponse honnête. On renvoie un
 * message, pas une ligne plate qui laisserait croire à des données à zéro.
 */
export function renderChart(input: ChartInput): { svg: string | null; note: string | null } {
  if (!input.series.length) {
    return { svg: null, note: "Aucune donnée à tracer : la série est vide." };
  }
  const draw = input.kind === "line" ? lineChart : input.kind === "donut" ? donutChart : barChart;
  return { svg: draw(input), note: null };
}

/** Un tableau en HTML, pour les comparaisons et les listes chiffrées. */
export function renderTable(input: {
  title: string;
  columns: string[];
  rows: (string | number)[][];
}): string {
  const head = input.columns.map((column) => `<th>${escapeXml(column)}</th>`).join("");
  const body = input.rows
    .slice(0, 200)
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeXml(String(cell))}</td>`).join("")}</tr>`)
    .join("");
  return `<table class="ai-table"><caption>${escapeXml(input.title)}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/**
 * Une mise en page : des blocs titrés, dans l'ordre où on les lit.
 *
 * C'est ce qui remplace un mur de paragraphes. Trois blocs au plus : au-delà, ce n'est
 * plus une mise en page, c'est un document, et l'assistant doit alors écrire un document.
 */
export function renderLayout(input: {
  title: string;
  blocks: { heading: string; body: string }[];
}): string {
  const blocks = input.blocks
    .slice(0, 6)
    .map(
      (block) =>
        `<section class="ai-block"><h3>${escapeXml(block.heading)}</h3><p>${escapeXml(
          block.body
        )}</p></section>`
    )
    .join("");
  return `<div class="ai-layout"><h2>${escapeXml(input.title)}</h2>${blocks}</div>`;
}
