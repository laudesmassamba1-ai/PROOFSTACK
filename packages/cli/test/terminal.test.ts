import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { TerminalHub } from "../src/terminal.js";

const hasPty = process.platform !== "win32" && spawnSync("script", ["--version"]).status === 0;
const hub = new TerminalHub();
const before = process.env.SHELL;
afterEach(() => {
  hub.dispose();
  process.env.SHELL = before;
});

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function open(cols: number, rows: number) {
  process.env.SHELL = "/bin/sh";
  const { id } = hub.start({ cwd: tmpdir(), cols, rows });
  let screen = "";
  const session = (
    hub as unknown as {
      sessions: Map<
        string,
        { listeners: Set<(event: string, payload: { data?: string }) => void> }
      >;
    }
  ).sessions.get(id);
  session?.listeners.add((event, payload) => {
    if (event === "data") screen += Buffer.from(payload.data ?? "", "base64").toString("utf8");
  });
  const until = async (text: string) => {
    for (let i = 0; i < 60 && !screen.includes(text); i += 1) await later(50);
    return screen;
  };
  return {
    id,
    until,
    screen: () => screen,
    type: (text: string) => hub.write(id, Buffer.from(text)),
  };
}

describe.skipIf(!hasPty)("the integrated terminal", () => {
  it("opens at the size of the window without typing anything", async () => {
    const terminal = open(101, 27);
    await later(400);
    expect(terminal.screen()).not.toContain("stty");
    terminal.type("stty size\r");
    expect(await terminal.until("27 101")).toContain("27 101");
  });

  it("never types into the program that is running when the window changes size", async () => {
    const terminal = open(90, 30);
    await later(300);
    // A program waiting for a line: a password prompt, an editor.
    terminal.type('read answer; echo "got=[$answer]"; stty size\r');
    await later(200);
    hub.resize(terminal.id, 120, 40);
    await later(500);
    terminal.type("mine\r");
    const screen = await terminal.until("40 120");
    expect(screen).toContain("got=[mine]");
    expect(screen).toContain("40 120");
  });
});
