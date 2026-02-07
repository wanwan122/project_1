import { cookies } from "next/headers";
import crypto from "node:crypto";
import { ENV } from "./env";

export type SessionUser = {
  username: string;
  role: "admin" | "user";
};

type UserAuth = {
  username: string;
  passwordHash: string;
  role: "admin" | "user";
};

const COOKIE_NAME = "wolf_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;

let cachedUsers: UserAuth[] | null = null;

function base64UrlEncode(input: string) {
  return Buffer.from(input).toString("base64url");
}

function base64UrlDecode(input: string) {
  return Buffer.from(input, "base64url").toString("utf8");
}

function sign(data: string) {
  return crypto
    .createHmac("sha256", ENV.SESSION_SECRET)
    .update(data)
    .digest("base64url");
}

function safeEqual(a: string, b: string) {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function hashPassword(password: string, salt?: Buffer) {
  const actualSalt = salt || crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, actualSalt, 64);
  return `${actualSalt.toString("base64")}:${hash.toString("base64")}`;
}

function verifyPassword(password: string, stored: string) {
  const [saltB64, hashB64] = stored.split(":");
  if (!saltB64 || !hashB64) return false;
  const salt = Buffer.from(saltB64, "base64");
  const expected = Buffer.from(hashB64, "base64");
  const actual = crypto.scryptSync(password, salt, 64);
  return safeEqual(actual.toString("base64"), expected.toString("base64"));
}

function parseUsers(): UserAuth[] {
  if (cachedUsers) return cachedUsers;

  const adminSet = new Set(
    ENV.ADMIN_USERS
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );

  const markRole = (username: string): "admin" | "user" => {
    if (adminSet.size === 0) return "admin";
    return adminSet.has(username) ? "admin" : "user";
  };

  if (!ENV.AUTH_USERS) {
    const defaultPassword = "wanwan1212";
    const users: UserAuth[] = ["wanwan", "cheryl"].map((username) => ({
      username,
      passwordHash: hashPassword(defaultPassword),
      role: markRole(username),
    }));
    cachedUsers = users;
    return users;
  }

  let parsed: Array<{ username: string; password?: string; passwordHash?: string }> = [];
  const raw = ENV.AUTH_USERS.trim();
  if (raw.startsWith("[")) {
    parsed = JSON.parse(raw);
  } else {
    parsed = raw
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const [username, password] = entry.split(":");
        return { username: username?.trim() || "", password: password?.trim() || "" };
      });
  }

  const users: UserAuth[] = parsed
    .filter((u) => u.username)
    .map((u) => ({
      username: u.username,
      passwordHash: u.passwordHash || hashPassword(u.password || ""),
      role: markRole(u.username),
    }));

  cachedUsers = users;
  return users;
}

export function authenticate(username: string, password: string): SessionUser | null {
  const users = parseUsers();
  const user = users.find((u) => u.username === username);
  if (!user) return null;
  if (!verifyPassword(password, user.passwordHash)) return null;
  return { username: user.username, role: user.role };
}

export function createSessionToken(user: SessionUser) {
  const payload = {
    username: user.username,
    role: user.role,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadJson = JSON.stringify(payload);
  const payloadB64 = base64UrlEncode(payloadJson);
  const signature = sign(payloadB64);
  return `${payloadB64}.${signature}`;
}

export async function setSession(user: SessionUser) {
  const token = createSessionToken(user);
  const cookieStore = await cookies();
  cookieStore.set({
    name: COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: ENV.NODE_ENV === "production",
    path: "/",
  });
}

export async function clearSession() {
  const cookieStore = await cookies();
  cookieStore.set({
    name: COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: ENV.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const [payloadB64, signature] = token.split(".");
  if (!payloadB64 || !signature) return null;
  const expected = sign(payloadB64);
  if (!safeEqual(signature, expected)) return null;
  const payload = JSON.parse(base64UrlDecode(payloadB64));
  if (!payload?.username || !payload?.exp) return null;
  if (Date.now() > payload.exp) return null;
  return { username: payload.username, role: payload.role };
}

export async function requireAuth() {
  const session = await getSession();
  if (!session) {
    return { ok: false as const, response: new Response("Unauthorized", { status: 401 }) };
  }
  return { ok: true as const, session };
}

export async function requireAdmin() {
  const auth = await requireAuth();
  if (!auth.ok) return auth;
  if (auth.session.role !== "admin") {
    return { ok: false as const, response: new Response("Forbidden", { status: 403 }) };
  }
  return { ok: true as const, session: auth.session };
}

export function listAuthUsers(): Array<{ username: string; role: "admin" | "user" }> {
  return parseUsers().map((u) => ({ username: u.username, role: u.role }));
}
