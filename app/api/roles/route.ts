import { listRoles } from "@/lib/roles";

export async function GET() {
  const roles = await listRoles();
  return Response.json({ ok: true, roles });
}
