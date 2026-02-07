import { appendMemory } from "../memory";
import { GameState, Room } from "../types";
import { getBaseRole } from "./roles/registry";

function buildTranscriptText(game: GameState, includeWolf: boolean) {
  return game.transcript
    .filter((m) => includeWolf || m.channel === "public")
    .map((m) => {
      const prefix = m.channel === "wolf" ? "【狼队】" : "";
      return `${new Date(m.ts).toLocaleString()} ${prefix}${m.playerName}：${m.text}`;
    })
    .join("\n");
}

export async function persistGameMemory(room: Room, game: GameState) {
  if (game.phase !== "end") return;
  const now = Date.now();
  for (const player of room.players) {
    if (player.type !== "ai") continue;
    if (!player.personaId || !player.model) continue;
    const baseRole = getBaseRole(game.roleAssignments[player.id]);
    const transcriptText = buildTranscriptText(game, baseRole === "werewolf");
    const text = `对局结束。结果：${game.result?.reason || ""}\n${transcriptText}`;
    await appendMemory(player.personaId, player.model, {
      ts: now,
      sourceGameId: game.id,
      text,
    });
  }
}
