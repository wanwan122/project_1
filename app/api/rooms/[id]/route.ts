import { requireAdmin, requireAuth } from "@/lib/auth";
import { buildRoomStateView } from "@/lib/game/engine";
import { traceLog } from "@/lib/trace";
import { deleteRoom, getRoomById, loadGameState, withRoomLock } from "@/lib/store";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const room = await getRoomById(id);
  if (!room) {
    return new Response("房间不存在", { status: 404 });
  }
  const game = room.gameId ? await loadGameState(room.gameId) : null;
  const view = buildRoomStateView({
    room,
    game,
    viewerName: auth.session.username,
  });

  return Response.json({ ok: true, room, view });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return withRoomLock(id, async () => {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const room = await getRoomById(id);
    if (!room) {
      return new Response("房间不存在", { status: 404 });
    }

    await deleteRoom(id);
    traceLog("api.rooms.delete", {
      roomId: id,
      roomName: room.name,
      roomStatus: room.status,
      gameId: room.gameId || null,
    });
    return Response.json({ ok: true });
  });
}
