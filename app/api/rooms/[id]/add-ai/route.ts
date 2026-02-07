import { requireAdmin } from "@/lib/auth";
import { publishRoomEvent } from "@/lib/events";
import { newId } from "@/lib/ids";
import { traceLog } from "@/lib/trace";
import { getPersona } from "@/lib/personas";
import { getDefaultModelId, getModelConfig } from "@/lib/model-config";
import { getRoomById, saveRoom } from "@/lib/store";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const room = await getRoomById(id);
  if (!room) return new Response("房间不存在", { status: 404 });

  if (room.status !== "lobby") {
    return new Response("游戏已开始，无法添加 AI", { status: 400 });
  }

  if (room.players.length >= room.maxPlayers) {
    return new Response("房间已满", { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const personaId = String(body.personaId || "").trim();
  const defaultModelId = getDefaultModelId();
  const modelId = String(body.model || defaultModelId || "").trim();
  const persona = await getPersona(personaId);
  if (!persona) {
    return new Response("人格不存在", { status: 400 });
  }
  if (!modelId) {
    return new Response("模型配置未加载", { status: 500 });
  }
  const modelConfig = getModelConfig(modelId);
  if (!modelConfig) {
    return new Response("模型不存在", { status: 400 });
  }

  const seat = room.players.length + 1;
  const player = {
    id: newId("ai"),
    name: `${seat}`,
    type: "ai" as const,
    personaId: persona.id,
    model: modelId,
    seat,
    alive: true,
  };

  room.players.push(player);
  await saveRoom(room);
  traceLog("api.rooms.add_ai", {
    roomId: room.id,
    playerId: player.id,
    playerName: player.name,
    seat: player.seat,
    model: player.model,
    personaId: player.personaId,
    playerCount: room.players.length,
  });

  publishRoomEvent(room.id, {
    type: "system",
    data: { ts: Date.now(), text: `AI 加入：${player.name}` },
  });

  return Response.json({ ok: true, room });
}
