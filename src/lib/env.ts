export interface AppEnv {
  nodeEnv: string;
  databasePath: string;
  sessionSecret: string;
  cookieSecure: boolean;
  trustProxy: boolean;
  adminUsername: string;
  adminPassword: string;
}

function parseBooleanEnv(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined) return defaultValue;
  const normalized = value.trim().toLowerCase();
  if (normalized === "") return defaultValue;
  if (normalized === "true" || normalized === "1" || normalized === "yes" || normalized === "on") {
    return true;
  }
  if (normalized === "false" || normalized === "0" || normalized === "no" || normalized === "off") {
    return false;
  }
  return defaultValue;
}

export function getEnv(overrideEnv?: Record<string, string | undefined>): AppEnv {
  const source = overrideEnv ?? process.env;
  const nodeEnv = source.NODE_ENV?.trim() || "development";
  const isProd = nodeEnv === "production";

  const rawSessionSecret = source.SESSION_SECRET?.trim() || "";
  if (isProd && rawSessionSecret.length < 16) {
    throw new Error("SESSION_SECRET must be set to at least 16 characters in production");
  }

  const rawAdminPassword = source.ADMIN_PASSWORD?.trim() || "";

  return {
    nodeEnv,
    databasePath: source.DATABASE_PATH?.trim() || "./data/mumtaz-cbt.db",
    sessionSecret: rawSessionSecret || "dev-local-session-secret-change-me-32chars",
    cookieSecure: parseBooleanEnv(source.COOKIE_SECURE, isProd),
    trustProxy: parseBooleanEnv(source.TRUST_PROXY, isProd),
    adminUsername: source.ADMIN_USERNAME?.trim() || "admin",
    adminPassword: rawAdminPassword || (isProd ? "" : "admin123"),
  };
}
