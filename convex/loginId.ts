/**
 * Sign-in identifier (owner 2026-12-21): Bảo mẫu sign in with a tên đăng nhập (lowercase letters
 * and digits only, no accents, spaces or symbols) because they do not use email; everyone else signs
 * in with email. Both live in `users.email` / the password account id, and never collide (no "@").
 */
export const USERNAME_PATTERN = /^[a-z0-9]{3,32}$/;
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

export function normalizeLoginId(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

export function isLoginUsername(value: string) {
  return USERNAME_PATTERN.test(value);
}

export function isLoginEmail(value: string) {
  return value.length <= 254 && EMAIL_PATTERN.test(value);
}

/** Accepted at sign-in: an email or a tên đăng nhập. */
export function isLoginId(value: string) {
  return isLoginEmail(value) || isLoginUsername(value);
}

/** The identifier a role must use: tên đăng nhập for Bảo mẫu, email for everyone else. */
export function loginIdErrorForRole(value: string, nanny: boolean): string | null {
  if (nanny) return isLoginUsername(value) ? null : "INVALID_USERNAME";
  return isLoginEmail(value) ? null : "INVALID_EMAIL";
}
