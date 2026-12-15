import { describe, expect, it } from "vitest";
import {
  clipboardSequence,
  completionsFor,
  decodeKeys,
  invertColumns,
  selectionText,
  visibleWidth,
  wrapAnsi,
} from "../src/hub-tui.js";

describe("decodeKeys", () => {
  it("reads printable text one character at a time", () => {
    expect(decodeKeys("ab")).toEqual([
      { kind: "text", value: "a" },
      { kind: "text", value: "b" },
    ]);
  });

  it("reads the arrow sequences a terminal actually sends", () => {
    expect(decodeKeys("\u001b[A\u001b[B\u001b[C\u001b[D").map((key) => key.kind)).toEqual([
      "up",
      "down",
      "right",
      "left",
    ]);
  });

  it("reads delete, home and end", () => {
    expect(decodeKeys("\u001b[3~\u001b[H\u001b[F").map((key) => key.kind)).toEqual([
      "delete",
      "home",
      "end",
    ]);
  });

  it("distinguishes a lone escape from an interrupted sequence", () => {
    expect(decodeKeys("\u001b").map((key) => key.kind)).toEqual(["escape"]);
    // A partial CSI (a chunk split mid-sequence) must not be typed into the buffer.
    expect(decodeKeys("\u001b[").map((key) => key.kind)).toEqual(["none"]);
  });

  it("maps the control keys to the actions the hub documents", () => {
    expect(decodeKeys("\r\t\u007f\u0003\u0004\u000c\u0015\u0017").map((key) => key.kind)).toEqual([
      "enter",
      "tab",
      "backspace",
      "interrupt",
      "eof",
      "clear",
      "killline",
      "killword",
    ]);
  });

  it("reads a bracketed paste as one chunk, keeping its spaces", () => {
    expect(decodeKeys("\u001b[200~https://exemple.fr/a b\n\u001b[201~")).toEqual([
      { kind: "paste", value: "https://exemple.fr/a b\n" },
    ]);
  });

  it("reads drag motion and the button release that ends a selection", () => {
    expect(decodeKeys("\u001b[<32;5;6M\u001b[<0;9;6m")).toEqual([
      { kind: "drag", x: 5, y: 6 },
      { kind: "release", x: 9, y: 6 },
    ]);
  });

  it("decodes SGR mouse clicks and the wheel, and ignores releases and other buttons", () => {
    expect(decodeKeys("\u001b[<0;12;7M")).toEqual([{ kind: "click", x: 12, y: 7 }]);
    expect(decodeKeys("\u001b[<0;12;7m")).toEqual([{ kind: "release", x: 12, y: 7 }]);
    expect(decodeKeys("\u001b[<64;5;5M")).toEqual([{ kind: "wheelup" }]);
    expect(decodeKeys("\u001b[<65;5;5M")).toEqual([{ kind: "wheeldown" }]);
    expect(decodeKeys("\u001b[<2;5;5M")).toEqual([]);
  });

  it("drops control characters it does not handle instead of showing them", () => {
    // Ctrl+B is the documented sidebar toggle; Ctrl+Z has no action and must not be typed.
    expect(decodeKeys("\u0002\u001a")).toEqual([{ kind: "toggleSidebar" }]);
  });
});

describe("selection and clipboard", () => {
  it("reads the characters under a screen rectangle", () => {
    const lines = ["  SCAN A SITE", "  URL  https://exemple.fr", "  [ Scan now ]"];
    expect(selectionText(lines, 3, 13, 1, 1)).toBe("SCAN A SITE");
    expect(selectionText(lines, 8, 25, 2, 2)).toBe("https://exemple.fr");
  });

  it("inverts only the selected columns", () => {
    const out = invertColumns("abcdef", 2, 3);
    expect(out).toContain("\u001b[7mb\u001b[27m");
    expect(out).toContain("\u001b[7mc\u001b[27m");
    expect(out.startsWith("a")).toBe(true);
    expect(out.endsWith("def")).toBe(true);
  });

  it("builds an OSC 52 sequence that carries the text", () => {
    const sequence = clipboardSequence("https://exemple.fr");
    expect(sequence.startsWith("\u001b]52;c;")).toBe(true);
    expect(sequence.endsWith("\u0007")).toBe(true);
    const encoded = sequence.slice("\u001b]52;c;".length, -1);
    expect(Buffer.from(encoded, "base64").toString("utf8")).toBe("https://exemple.fr");
  });
});

describe("completionsFor", () => {
  it("lists commands by prefix", () => {
    const commands = completionsFor("/he").map((item) => item.command);
    expect(commands).toEqual(["/help"]);
  });

  it("keeps every match, so a partial prefix is still a menu", () => {
    const commands = completionsFor("/lo").map((item) => item.command);
    expect(commands).toEqual(["/login", "/logout"]);
  });

  it("offers nothing once the command is followed by a space", () => {
    // Typing arguments is not the moment to suggest command names.
    expect(completionsFor("/audit fail")).toEqual([]);
  });

  it("offers nothing for plain text, which goes to the agent", () => {
    expect(completionsFor("explique ce module")).toEqual([]);
  });

  it("is case insensitive, because nobody types the slash command in caps", () => {
    expect(completionsFor("/WHO").map((item) => item.command)).toEqual(["/whoami"]);
  });
});

describe("wrapAnsi", () => {
  const red = "\u001b[31m";
  const reset = "\u001b[0m";

  it("leaves a line that fits untouched", () => {
    expect(wrapAnsi("short", 20)).toEqual(["short"]);
  });

  it("wraps by visible width, not by escape length", () => {
    const line = `${red}abcdef${reset}`;
    expect(visibleWidth(line)).toBe(6);
    expect(wrapAnsi(line, 6)).toEqual([line]);
  });

  it("closes the colour at the break and reopens it on the next line", () => {
    const lines = wrapAnsi(`${red}abcdefgh${reset}`, 4);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(`${red}abcd${reset}`);
    expect(lines[1]).toBe(`${red}efgh${reset}`);
  });

  it("keeps the text intact when reassembled", () => {
    const wrapped = wrapAnsi("un deux trois quatre", 7);
    expect(wrapped.join(" ").replace(/\s+/g, " ")).toBe("un deux trois quatre");
  });
});
