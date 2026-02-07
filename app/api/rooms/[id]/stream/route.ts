import { requireAuth } from "@/lib/auth";
import { subscribeRoom } from "@/lib/events";
import { buildRoomStateView } from "@/lib/game/engine";
import { canSeeWolfChat } from "@/lib/game/roles/registry";
import { getRoomById, loadGameState } from "@/lib/store";
import { traceLog } from "@/lib/trace";

function formatEvent(type: string, data: any) {
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id: roomId } = await context.params;
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const initialRoom = await getRoomById(roomId);
  if (!initialRoom) {
    return new Response("房间不存在", { status: 404 });
  }
  const viewer = initialRoom.players.find((p) => p.name === auth.session.username);
  const isAdminViewer = auth.session.role === "admin";
  if (!viewer && !isAdminViewer) {
    return new Response("你不在房间中", { status: 403 });
  }
  const initialGame = initialRoom.gameId
    ? await loadGameState(initialRoom.gameId)
    : null;
  const initialViewerCanSeeWolfChat =
    initialGame && viewer && initialGame.roleAssignments[viewer.id]
      ? canSeeWolfChat(initialGame, viewer.id)
      : false;

  const encoder = new TextEncoder();

  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let viewerCanSeeWolfChat = initialViewerCanSeeWolfChat;

      const send = (type: string, data: any) => {
        if (closed) return;
        controller.enqueue(encoder.encode(formatEvent(type, data)));
      };

      const sendRoomState = async () => {
        try {
          const room = await getRoomById(roomId);
          if (!room) return;
          const game = room.gameId ? await loadGameState(room.gameId) : null;
          const viewerName = room.players.some((p) => p.name === auth.session.username)
            ? auth.session.username
            : undefined;
          const view = buildRoomStateView({
            room,
            game,
            viewerName,
          });
          if (game) {
            const viewer = room.players.find((p) => p.name === auth.session.username);
            if (viewer) {
              viewerCanSeeWolfChat = canSeeWolfChat(game, viewer.id);
            } else {
              viewerCanSeeWolfChat = false;
            }
          } else {
            viewerCanSeeWolfChat = false;
          }
          send("room_state", view);
        } catch (error) {
          traceLog("api.stream.send_room_state.error", {
            roomId,
            error: error instanceof Error ? error.message : String(error),
          });
          send("error", { ts: Date.now(), message: "房间状态刷新失败" });
        }
      };

      const unsubscribe = subscribeRoom(roomId, (event) => {
        if (event.type === "wolf_chat" && !viewerCanSeeWolfChat) return;
        send(event.type, event.data);
        void sendRoomState();
      });

      void sendRoomState();

      const keepAlive = setInterval(() => {
        send("ping", { ts: Date.now() });
      }, 15000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepAlive);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Stream may already be closed by runtime disconnect.
        }
      };
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
