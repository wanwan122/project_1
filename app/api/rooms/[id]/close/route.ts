import { requireAdmin } from "@/lib/auth";
import { publishRoomEvent } from "@/lib/events";
import { traceLog } from "@/lib/trace";
import { RoomEvent } from "@/lib/types";
import {
  appendGameEvents,
  getRoomById,
  loadGameState,
  saveGameState,
  saveRoom,
  withRoomLock,
} from "@/lib/store";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return withRoomLock(id, async () => {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const room = await getRoomById(id);
    if (!room) return new Response("房间不存在", { status: 404 });

    traceLog("api.close.request", {
      roomId: room.id,
      status: room.status,
      gameId: room.gameId || null,
    });

    if (room.status === "ended") {
      return Response.json({ ok: true, room });
    }

    const ts = Date.now();
    const events: RoomEvent[] = [
      { type: "system", data: { ts, text: "管理员已关闭房间。" } },
    ];

    if (room.gameId) {
      const game = await loadGameState(room.gameId);
      if (game && game.phase !== "end") {
        game.phase = "end";
        game.pending = { kind: null, required: [] };
        game.result = game.result || {
          winners: "neutral",
          reason: "管理员关闭房间",
        };
        await saveGameState(game);
        events.push({ type: "phase", data: { ts, phase: "end", day: game.day } });
      }
      if (game) {
        await appendGameEvents(game.id, events);
      }
    }

    room.status = "ended";
    await saveRoom(room);

    for (const event of events) {
      publishRoomEvent(room.id, event);
    }

    traceLog("api.close.done", {
      roomId: room.id,
      gameId: room.gameId || null,
      events: events.map((event) => event.type),
    });

    return Response.json({ ok: true, room });
  });
}
