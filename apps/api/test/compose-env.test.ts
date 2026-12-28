import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * On the VPS a variable that docker-compose does not name never reaches the process: the
 * secret is in the file, the button stays hidden, and nothing says why.
 */
describe("docker-compose.yml", () => {
  const compose = readFileSync(new URL("../../../docker-compose.yml", import.meta.url), "utf8");
  const app = compose.slice(compose.indexOf("  app:"), compose.indexOf("\n  scan:"));
  const scan = compose.slice(compose.indexOf("\n  scan:"));
  const SECRETS = [
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
    "SASPAY_API_KEY",
    "SASPAY_WEBHOOK_SECRET",
    "SASPAY_FEE_CHARGE_MODE",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "PROOFCORE_HUB_TOKEN",
    "PROOFCORE_ADMIN_TOKEN",
    "MANAGED_AI_PROVIDER",
    "MANAGED_AI_API_KEY",
    "MANAGED_AI_MODEL",
    "SMTP_HOST",
    "SMTP_USER",
    "SMTP_PASS",
    "ADMIN_EMAILS",
  ];

  it.each(SECRETS)("hands %s to the application, empty by default, and to nothing else", (name) => {
    expect(app).toContain(`${name}: \${${name}:-}`);
    expect(scan).not.toContain(`${name}:`);
  });

  it("gives one origin for the sign-in callback, not the list of web origins", () => {
    expect(app).toContain(
      "OAUTH_CALLBACK_ORIGIN: ${OAUTH_CALLBACK_ORIGIN:-https://proofcore.online}"
    );
  });
});
