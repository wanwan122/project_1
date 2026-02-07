import { authenticate, setSession } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { headers } from "next/headers";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const username = String(body.username || "").trim();
  const password = String(body.password || "");

  const requestHeaders = await headers();
  const ip = requestHeaders.get("x-forwarded-for") || "local";
  const limitKey = `login:${ip}:${username}`;
  if (!checkRateLimit(limitKey, 10, 60 * 1000)) {
    return new Response("请求过于频繁", { status: 429 });
  }

  const user = authenticate(username, password);
  if (!user) {
    return new Response("用户名或密码错误", { status: 401 });
  }

  await setSession(user);
  return Response.json({ ok: true, user });
}
