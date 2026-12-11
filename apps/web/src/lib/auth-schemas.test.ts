import { describe, expect, it } from "vitest";
import { type AuthMessages, validateAuthValues } from "./auth-schemas.js";

const messages: AuthMessages = {
  email: "Adresse e-mail invalide",
  required: "Champ requis",
  min2: "Deux caractères minimum",
  password10: "Dix caractères minimum",
};

describe("auth schemas", () => {
  it("reports every field error with the requested language", async () => {
    const errors = await validateAuthValues(
      "up",
      { email: "pas-un-email", password: "court", name: "A", workspace: "" },
      messages
    );

    expect(errors).toEqual({
      email: messages.email,
      password: messages.password10,
      name: messages.min2,
      workspace: messages.min2,
    });
  });

  it("accepts a complete sign-up", async () => {
    const errors = await validateAuthValues(
      "up",
      {
        email: "ada@example.com",
        password: "correct horse battery",
        name: "Ada",
        workspace: "Analytical",
      },
      messages
    );

    expect(errors).toBeNull();
  });

  it("keeps sign-in to the two fields the form shows", async () => {
    const errors = await validateAuthValues(
      "in",
      { email: "ada@example.com", password: "x", name: "", workspace: "" },
      messages
    );

    expect(errors).toBeNull();
  });

  it("still requires an email and a password on sign-in", async () => {
    const errors = await validateAuthValues(
      "in",
      { email: "", password: "", name: "", workspace: "" },
      messages
    );

    expect(errors).toEqual({
      email: messages.email,
      password: messages.required,
    });
  });
});
