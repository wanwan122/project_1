import { listPersonas } from "@/lib/personas";

export async function GET() {
  const personas = await listPersonas();
  return Response.json({ ok: true, personas });
}
