import { requireAdmin, requireAuth } from "@/lib/auth";
import { getBoard } from "@/lib/boards";
import { publishRoomEvent } from "@/lib/events";
import { newId } from "@/lib/ids";
import { traceLog } from "@/lib/trace";
import { getRooms, saveRoom, ensureDataDirs } from "@/lib/store";

export async function GET() {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;
  const rooms = await getRooms();
  return Response.json({ ok: true, rooms });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  await ensureDataDirs();

  const body = await request.json().catch(() => ({}));
  const name = String(body.name || "").trim() || "未命名房间";
  const boardId = String(body.boardId || "").trim();
  const board = getBoard(boardId);
  if (!board) {
    return new Response("板子不存在", { status: 400 });
  }
  const maxPlayers = Number(body.maxPlayers || board.playerCount) || board.playerCount;

  const room = {
    id: newId("room"),
    name,
    boardId,
    maxPlayers,
    status: "lobby" as const,
    createdAt: Date.now(),
    createdBy: auth.session.username,
    players: [],
  };

  await saveRoom(room);
  traceLog("api.rooms.create", {
    roomId: room.id,
    name: room.name,
    boardId: room.boardId,
    maxPlayers: room.maxPlayers,
    createdBy: room.createdBy,
  });
  publishRoomEvent(room.id, {
    type: "system",
    data: { ts: Date.now(), text: `房间已创建：${room.name}` },
  });

  return Response.json({ ok: true, room });
}
