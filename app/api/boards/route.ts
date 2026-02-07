import { listBoards } from "@/lib/boards";

export async function GET() {
  return Response.json({ ok: true, boards: listBoards() });
}
