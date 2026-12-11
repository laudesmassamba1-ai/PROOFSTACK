export type AuthMode = "in" | "up";

export interface AuthValues {
  email: string;
  password: string;
  name: string;
  workspace: string;
}

export interface AuthMessages {
  email: string;
  required: string;
  min2: string;
  password10: string;
}

export async function validateAuthValues(
  mode: AuthMode,
  values: AuthValues,
  messages: AuthMessages
): Promise<Record<string, string> | null> {
  const { z } = await import("zod");
  const signIn = z.object({
    email: z.string().email(messages.email),
    password: z.string().min(1, messages.required),
  });
  const signUp = signIn
    .extend({
      name: z.string().min(2, messages.min2),
      workspace: z.string().min(2, messages.min2),
    })
    .refine((value) => value.password.length >= 10, {
      message: messages.password10,
      path: ["password"],
    });
  const parsed = (mode === "in" ? signIn : signUp).safeParse(values);
  if (parsed.success) return null;
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) errors[String(issue.path[0])] = issue.message;
  return errors;
}
