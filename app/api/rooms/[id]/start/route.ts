import { requireAdmin } from "@/lib/auth";
import { getBoard } from "@/lib/boards";
import { publishRoomEvent } from "@/lib/events";
import { runAiUntilStable } from "@/lib/game/ai";
import { persistGameMemory } from "@/lib/game/archive";
import { createGame } from "@/lib/game/engine";
import { traceLog } from "@/lib/trace";
import { RoomEvent } from "@/lib/types";
import {
  appendGameEvent,
  getRoomById,
  saveGameState,
  saveRoom,
} from "@/lib/store";

async function emitGameEvents(roomId: string, gameId: string, events: RoomEvent[]) {
  for (const event of events) {
    publishRoomEvent(roomId, event);
    await appendGameEvent(gameId, event);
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
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const room = await getRoomById(id);
  if (!room) return new Response("房间不存在", { status: 404 });
  if (room.status !== "lobby") {
    return new Response("房间已开始", { status: 400 });
  }

  const board = getBoard(room.boardId);
  if (!board) {
    return new Response("板子不存在", { status: 400 });
  }

  if (room.players.length !== board.playerCount) {
    return new Response("玩家人数不符合板子要求", { status: 400 });
  }

  const { game, events: openingEvents } = createGame(room, board);
  traceLog("api.start.created_game", {
    roomId: room.id,
    gameId: game.id,
    boardId: game.boardId,
    players: room.players.map((player) => ({
      id: player.id,
      name: player.name,
      type: player.type,
      seat: player.seat,
      alive: player.alive,
      role: game.roleAssignments[player.id],
      model: player.model || null,
      personaId: player.personaId || null,
    })),
    snapshot: snapshotState(game),
  });
  room.status = "in_game";
  room.gameId = game.id;
  await saveRoom(room);
  await saveGameState(game);

  await emitGameEvents(room.id, game.id, [
    { type: "system", data: { ts: Date.now(), text: "游戏开始，进入黑夜。" } },
    ...openingEvents,
  ]);

  let aiFlushed = false;
  const aiEvents = await runAiUntilStable({
    room,
    game,
    onProgress: async (progressEvents) => {
      aiFlushed = true;
      await saveGameState(game);
      if (progressEvents.length > 0) {
        await emitGameEvents(room.id, game.id, progressEvents);
      }
    },
  });
  traceLog("api.start.ai_batch", {
    roomId: room.id,
    gameId: game.id,
    aiEventCount: aiEvents.length,
    aiEventTypes: aiEvents.map((event) => event.type),
    afterAi: snapshotState(game),
  });
  await saveGameState(game);
  if (!aiFlushed) {
    await emitGameEvents(room.id, game.id, aiEvents);
  }

  if (game.phase === "end") {
    room.status = "ended";
    await saveRoom(room);
    await persistGameMemory(room, game);
    traceLog("api.start.game_end", {
      roomId: room.id,
      gameId: game.id,
      result: game.result || null,
    });
  }

  return Response.json({ ok: true, room, game });
}
