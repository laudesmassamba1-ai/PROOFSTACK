import { spawn } from "node:child_process";

/**
 * A browser must not outlive the program that started it.
 *
 * An `exit` hook never runs when that program is killed, and each browser left behind kept
 * about 280 MB of memory. This guard holds the read end of a pipe the program keeps open:
 * the system closes it however the program ends, and the guard then stops the browser and
 * removes its temporary profile.
 *
 * The script is a constant; the process id and the folder are passed as arguments.
 */
const SCRIPT =
  'cat >/dev/null; kill -9 "$1" 2>/dev/null; [ -n "$2" ] && { rm -rf -- "$2"; sleep 1; rm -rf -- "$2"; }';

/** Returns a function that dismisses the guard, once the browser was closed normally. */
export function guardBrowser(pid: number | undefined, ownedProfile: string): () => void {
  if (!pid || process.platform === "win32") return () => undefined;
  const guard = spawn("/bin/sh", ["-c", SCRIPT, "proofcore-guard", String(pid), ownedProfile], {
    stdio: ["pipe", "ignore", "ignore"],
    // Its own session: Ctrl+C in a terminal must not stop the guard before its work.
    detached: true,
    shell: false,
  });
  // Without a guard the browser still works; the exit hook remains.
  guard.on("error", () => undefined);
  guard.stdin?.on("error", () => undefined);
  guard.unref();
  (guard.stdin as unknown as { unref?: () => void } | null)?.unref?.();
  return () => {
    guard.kill("SIGKILL");
  };
}
