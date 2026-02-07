import { getSession } from "@/lib/auth";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return new Response("未登录", { status: 401 });
  }
  return Response.json({ ok: true, user: session });
}
