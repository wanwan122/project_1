import { requireAuth } from "@/lib/auth";
import { publishRoomEvent } from "@/lib/events";
import { ActionInput, applyAction } from "@/lib/game/engine";
import { runAiUntilStable } from "@/lib/game/ai";
import { persistGameMemory } from "@/lib/game/archive";
import { checkRateLimit } from "@/lib/rateLimit";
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
import { headers } from "next/headers";

async function emitGameEvents(roomId: string, gameId: string, events: RoomEvent[]) {
  if (events.length === 0) return;
  await appendGameEvents(gameId, events);
  for (const event of events) {
    publishRoomEvent(roomId, event);
  }
}

function snapshotState(game: any) {
  return {
    day: game.day,
    phase: game.phase,
    pendingKind: game.pending?.kind,
    pendingRequired: [...(game.pending?.required || [])],
    nextPhase: game.pending?.nextPhase,
    nightRole: game.pending?.nightRole,
    nightIndex: game.pending?.nightIndex,
    aliveCount: (game.aliveIds || []).length,
    sheriffId: game.sheriffId,
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return withRoomLock(id, async () => {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    const requestHeaders = await headers();
    const ip = requestHeaders.get("x-forwarded-for") || "local";
    const limitKey = `action:${ip}:${auth.session.username}`;
    if (!checkRateLimit(limitKey, 120, 60 * 1000)) {
      return new Response("操作过于频繁", { status: 429 });
    }

    const room = await getRoomById(id);
    if (!room) return new Response("房间不存在", { status: 404 });
    if (room.status !== "in_game") return new Response("房间已关闭", { status: 400 });
    if (!room.gameId) return new Response("游戏未开始", { status: 400 });

    const game = await loadGameState(room.gameId);
    if (!game) return new Response("游戏状态丢失", { status: 500 });

    const player = room.players.find((p) => p.name === auth.session.username);
    if (!player) return new Response("你不在房间中", { status: 403 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return new Response("请求体格式错误", { status: 400 });
    }
    if (!body || typeof (body as ActionInput).type !== "string") {
      return new Response("操作类型缺失", { status: 400 });
    }
    const action = body as ActionInput;

    traceLog("api.action.request", {
      roomId: room.id,
      gameId: game.id,
      actorId: player.id,
      actorName: player.name,
      actorType: player.type,
      actionType: action.type,
      payload: action.payload || null,
      before: snapshotState(game),
    });

    const result = applyAction({ room, game, player, action });
    traceLog("api.action.apply_result", {
      roomId: room.id,
      gameId: game.id,
      actorId: player.id,
      actorName: player.name,
      actionType: action.type,
      ok: result.ok,
      error: result.ok ? null : result.error,
      eventCount: result.ok ? result.events.length : 0,
      eventTypes: result.ok ? result.events.map((event) => event.type) : [],
      after: snapshotState(game),
    });
    if (!result.ok) {
      return new Response(result.error, { status: 400 });
    }

    await saveGameState(game);
    await saveRoom(room);
    await emitGameEvents(room.id, game.id, result.events);

    let aiFlushed = false;
    const aiEvents = await runAiUntilStable({
      room,
      game,
      onProgress: async (progressEvents) => {
        aiFlushed = true;
        await saveGameState(game);
        await saveRoom(room);
        if (progressEvents.length > 0) {
          await emitGameEvents(room.id, game.id, progressEvents);
        }
      },
    });
    traceLog("api.action.ai_batch", {
      roomId: room.id,
      gameId: game.id,
      aiEventCount: aiEvents.length,
      aiEventTypes: aiEvents.map((event) => event.type),
      afterAi: snapshotState(game),
    });
    await saveGameState(game);
    await saveRoom(room);
    if (!aiFlushed) {
      await emitGameEvents(room.id, game.id, aiEvents);
    }

    if (game.phase === "end") {
      room.status = "ended";
      await saveRoom(room);
      await persistGameMemory(room, game);
      traceLog("api.action.game_end", {
        roomId: room.id,
        gameId: game.id,
        result: game.result || null,
      });
    }

    return Response.json({ ok: true });
  });
}
