/**
 * Góp ý kỹ thuật / log lỗi (owner 2026-12-22). Pure helpers shared by convex/techReports.ts, the browser
 * (src/tech/errorLog.js) and the tests. Error text is cleaned on both sides: it may quote what people typed.
 */
export const TECH_FORBIDDEN = "TECH_FORBIDDEN";
export const TECH_INVALID = "TECH_INVALID";
export const TECH_TOO_MANY = "TECH_TOO_MANY";

export const TECH_MESSAGE_MAX = 2000;
export const TECH_NOTE_MAX = 1000;
export const TECH_REPORTS_PER_DAY = 20;
/** New distinct errors kept per 24 h: a broken release must not flood the table. */
export const TECH_NEW_ERRORS_PER_DAY = 200;

export const TECH_KINDS = ["bug", "idea"] as const;
export const TECH_STATUSES = ["new", "doing", "done"] as const;
export const ERROR_SOURCES = ["screen", "action", "network", "background"] as const;

export const isTechKind = (value: string) => (TECH_KINDS as readonly string[]).includes(value);
export const isTechStatus = (value: string) => (TECH_STATUSES as readonly string[]).includes(value);

/** One line without emails, tokens, storage keys, record ids or long numbers (phone, CCCD). */
export function cleanErrorText(value: unknown, max = 300) {
  return String(value ?? "")
    .replace(/\[Request ID: [^\]]*\]\s*/g, "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/eyJ[\w-]+\.[\w.-]+/g, "[token]")
    .replace(/\bcvx_\w+/g, "[tệp]")
    .replace(/\b(?=[a-z]*\d)[a-z0-9]{24,}\b/gi, "[id]")
    .replace(/\d{8,}/g, "[số]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Page path without record ids or the query string. */
export function cleanErrorPath(value: unknown) {
  return String(value ?? "").split(/[?#]/)[0].split("/").map((part) => (/^(?=.*\d)[\w-]{16,}$/.test(part) ? ":id" : part)).join("/").slice(0, 160);
}

/** The same problem for different people or records is one row. */
export function errorFingerprint(error: { source: string; where?: string; message: string }) {
  return [error.source, error.where || "", error.message.replace(/\d+/g, "#")].join("|").slice(0, 480);
}

/** Phone / browser in a few words, from the user agent. */
export function deviceLabel(userAgent: unknown) {
  const ua = String(userAgent ?? "");
  const app = ua.match(/LvtCrmApp\/([\w.-]+)/);
  const system = /iPhone|iPad/.test(ua)
    ? `iOS ${(ua.match(/OS (\d+)[_.]/) || [])[1] || ""}`
    : /Android/.test(ua)
      ? `Android ${(ua.match(/Android (\d+)/) || [])[1] || ""}`
      : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : "Thiết bị khác";
  const browser = app
    ? `app ${app[1]}`
    : /Edg\//.test(ua) ? "Edge" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "";
  return [system.trim(), browser].filter(Boolean).join(" · ");
}
