import { requireAdmin } from "@/lib/auth";
import { publishRoomEvent } from "@/lib/events";
import { newId } from "@/lib/ids";
import { getDefaultModelId, getModelConfig } from "@/lib/model-config";
import { listPersonas } from "@/lib/personas";
import { traceLog } from "@/lib/trace";
import { getRoomById, saveRoom, withRoomLock } from "@/lib/store";

function pickRandom<T>(items: T[]) {
  if (items.length === 0) return null;
  const idx = Math.floor(Math.random() * items.length);
  return items[idx];
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return withRoomLock(id, async () => {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const room = await getRoomById(id);
    if (!room) return new Response("房间不存在", { status: 404 });
    if (room.status !== "lobby") {
      return new Response("游戏已开始，无法补充 AI", { status: 400 });
    }
    if (room.players.length >= room.maxPlayers) {
      return new Response("房间已满", { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const defaultModelId = getDefaultModelId();
    const modelId = String(body.model || defaultModelId || "").trim();
    if (!modelId) {
      return new Response("模型配置未加载", { status: 500 });
    }
    const modelConfig = getModelConfig(modelId);
    if (!modelConfig) {
      return new Response("模型不存在", { status: 400 });
    }

    const personas = await listPersonas();
    if (personas.length === 0) {
      return new Response("人格列表为空，无法添加 AI", { status: 500 });
    }

    const addedIds: string[] = [];
    while (room.players.length < room.maxPlayers) {
      const seat = room.players.length + 1;
      const persona = pickRandom(personas);
      if (!persona) break;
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
      addedIds.push(player.id);
    }

    await saveRoom(room);
    traceLog("api.rooms.fill_ai", {
      roomId: room.id,
      addedCount: addedIds.length,
      modelId,
      playerCount: room.players.length,
      maxPlayers: room.maxPlayers,
      addedIds,
    });

    publishRoomEvent(room.id, {
      type: "system",
      data: {
        ts: Date.now(),
        text: `已一键补满房间，新增 AI：${addedIds.length} 名。`,
      },
    });

    return Response.json({
      ok: true,
      addedCount: addedIds.length,
      room,
    });
  });
}

