import { requireAuth } from "@/lib/auth";
import { publishRoomEvent } from "@/lib/events";
import { newId } from "@/lib/ids";
import { traceLog } from "@/lib/trace";
import { getRoomById, saveRoom } from "@/lib/store";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const room = await getRoomById(id);
  if (!room) return new Response("房间不存在", { status: 404 });

  if (room.status !== "lobby") {
    return new Response("游戏已开始，无法加入", { status: 400 });
  }

  const existing = room.players.find((p) => p.name === auth.session.username);
  if (existing) {
    return Response.json({ ok: true, room });
  }

  if (room.players.length >= room.maxPlayers) {
    return new Response("房间已满", { status: 400 });
  }

  const seat = room.players.length + 1;
  const player = {
    id: newId("player"),
    name: auth.session.username,
    type: "human" as const,
    seat,
    alive: true,
  };

  room.players.push(player);
  await saveRoom(room);
  traceLog("api.rooms.join", {
    roomId: room.id,
    playerId: player.id,
    playerName: player.name,
    seat: player.seat,
    type: player.type,
    playerCount: room.players.length,
  });
  publishRoomEvent(room.id, {
    type: "system",
    data: { ts: Date.now(), text: `${player.name} 加入了房间。` },
  });

  return Response.json({ ok: true, room });
}
