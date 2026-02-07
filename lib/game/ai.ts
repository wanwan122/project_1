import { aiGenerateText } from "../ai";
import { getBoard } from "../boards";
import { getPersona } from "../personas";
import { loadMemory } from "../memory";
import { getDefaultModelId } from "../model-config";
import { traceLog } from "../trace";
import { ActionInput, ChatMessage, GameState, Player, Room, RoomEvent } from "../types";
import { newId } from "../ids";
import { applyAction } from "./engine";
import {
  canJoinWolfKill,
  canSeeWolfChat,
  getAlignment,
  getBaseRole,
  getRoleName,
  isWerewolfRole,
} from "./roles/registry";
import { getRuleSet } from "./rulesets";

const JSON_INSTRUCTION = [
  "必须仅输出 JSON，不要输出多余文字。",
  "是/否类输出：{\"value\":true/false}",
  "选人类输出：{\"targets\":[座位号,...]}（可多选）",
  "文本类输出：{\"text\":\"内容\"}",
  "座位号必须来自候选列表。",
].join("\n");

type DecisionJson = {
  value?: boolean;
  targets?: number[];
  text?: string;
};

const DEATH_CAUSE_LABEL: Record<string, string> = {
  wolf_kill: "狼刀",
  poison: "毒杀",
  vote: "放逐",
  self_destruct: "自爆",
  wolf_king_take: "白狼王带走",
  hunter_shoot: "猎人开枪",
};

function clipText(text: string, max = 1200) {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}...[truncated:${text.length - max}]`;
}

function snapshotState(game: GameState) {
  return {
    day: game.day,
    phase: game.phase,
    pendingKind: game.pending.kind,
    pendingRequired: [...game.pending.required],
    nextPhase: game.pending.nextPhase,
    nightRole: game.pending.nightRole,
    nightIndex: game.pending.nightIndex,
    aliveCount: game.aliveIds.length,
    sheriffId: game.sheriffId,
    sheriffRound: game.sheriffRound,
    sheriffCandidates: [...game.sheriffCandidates],
  };
}

function pushWolfSystemMessage(room: Room, game: GameState, text: string): RoomEvent {
  const message: ChatMessage = {
    id: newId("chat"),
    ts: Date.now(),
    roomId: room.id,
    playerId: "system",
    playerName: "系统",
    speakerType: "system",
    channel: "wolf",
    text,
  };
  game.transcript.push(message);
  return { type: "wolf_chat", data: message };
}

function shuffleList<T>(list: T[]) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickRandom<T>(list: T[]) {
  if (list.length === 0) return null;
  const idx = Math.floor(Math.random() * list.length);
  return list[idx];
}

const NIGHT_STEP_LABEL: Record<string, string> = {
  wild_child_pick: "野孩子选择榜样",
  cupid_link: "丘比特连线",
  admirer_link: "迷妹连线",
  guard: "守卫守护",
  wolf_kill: "狼人刀人",
  seer_check: "预言家验人",
  dreamer_peek: "梦魇者窥视",
  crow_mark: "乌鸦标记",
  wolf_shaman_check: "狼巫查验",
  nightmare_block: "梦魇封锁",
  time_queen_kill: "时空女王击杀",
  psychic_peek: "通灵师查验",
  gargoyle_check: "石像鬼查验",
  mirror_check: "魔镜少女查验",
  dancer_select: "舞者起舞",
  witch: "女巫用药",
  miracle_give: "奇迹商人交易",
};

function summarizeBoardRoles(roleIds: string[]) {
  const ordered: string[] = [];
  const count = new Map<string, number>();
  for (const roleId of roleIds) {
    if (!count.has(roleId)) ordered.push(roleId);
    count.set(roleId, (count.get(roleId) || 0) + 1);
  }
  return ordered
    .map((roleId) => {
      const num = count.get(roleId) || 0;
      const name = getRoleName(roleId);
      return num > 1 ? `${name}x${num}` : `${name}`;
    })
    .join("、");
}

function summarizeNightOrder(order: string[]) {
  return order
    .map((step) => NIGHT_STEP_LABEL[step] || step)
    .join(" -> ");
}

function aliveTargets(room: Room, game: GameState, excludeId?: string) {
  return room.players.filter((p) => game.aliveIds.includes(p.id) && p.id !== excludeId);
}

function getBaseRoleId(game: GameState, playerId: string) {
  return getBaseRole(game.roleAssignments[playerId]);
}

function visibleChats(game: GameState, playerId: string) {
  if (canSeeWolfChat(game, playerId)) return game.transcript;
  return game.transcript.filter((m) => m.channel === "public");
}

function toSeatRef(room: Room, playerId?: string) {
  if (!playerId) return "未知";
  const seat = room.players.find((p) => p.id === playerId)?.seat;
  return seat ? `${seat}号` : "未知";
}

function formatAliveSeats(room: Room, game: GameState) {
  return room.players
    .filter((p) => game.aliveIds.includes(p.id))
    .sort((a, b) => a.seat - b.seat)
    .map((p) => `${p.seat}号`)
    .join("、");
}

function formatCandidateLines(
  candidates: Player[],
  game: GameState,
  viewerId: string
) {
  const canSeeWolfPack = canSeeWolfChat(game, viewerId);
  return candidates
    .slice()
    .sort((a, b) => a.seat - b.seat)
    .map((player) => {
      let extra = "";
      if (canSeeWolfPack && isWerewolfRole(game.roleAssignments[player.id])) {
        extra = "（狼人）";
      }
      return `${player.seat}号${extra}`;
    });
}

function formatVoteSnapshot(room: Room, votes: Record<string, string | null | undefined>) {
  return Object.entries(votes)
    .filter(([, targetId]) => Boolean(targetId))
    .map(([voterId, targetId]) => {
      const voterSeat = toSeatRef(room, voterId);
      const targetSeat = toSeatRef(room, targetId || undefined);
      return `${voterSeat}->${targetSeat}`;
    })
    .join("，");
}

function formatPendingDeaths(room: Room, game: GameState) {
  const details = game.pendingDeathDetails || [];
  if (details.length === 0) return "无";
  return details
    .map((detail) => {
      const cause = DEATH_CAUSE_LABEL[detail.cause] || detail.cause;
      return `${toSeatRef(room, detail.playerId)}(${cause})`;
    })
    .join("，");
}

function formatDeferredFirstNightDeaths(room: Room, game: GameState) {
  const details = game.deferredFirstNightDeaths || [];
  if (details.length === 0) return "无";
  return details
    .map((detail) => toSeatRef(room, detail.playerId))
    .join("，");
}

function buildStateDigest(room: Room, game: GameState) {
  const lines: string[] = [];
  const pendingKind = game.pending.kind || "无";
  const pendingRequiredSeats = (game.pending.required || [])
    .map((id) => toSeatRef(room, id))
    .join("、");
  lines.push(
    `流程待办：${pendingKind}${
      pendingRequiredSeats ? `（待操作：${pendingRequiredSeats}）` : ""
    }。`
  );
  if (game.pending.kind === "night" && game.pending.nightRole) {
    lines.push(
      `夜晚步骤：${NIGHT_STEP_LABEL[game.pending.nightRole] || game.pending.nightRole}。`
    );
  }

  if (game.sheriffCandidates.length > 0) {
    lines.push(
      `上警名单：${game.sheriffCandidates.map((id) => toSeatRef(room, id)).join("、")}。`
    );
  }
  const voteHistory = (game.stateTimeline || []).filter((item) =>
    ["sheriff_vote", "sheriff_result", "day_vote", "day_vote_result"].includes(item.tag)
  );
  if (voteHistory.length > 0) {
    lines.push(
      `历史投票记录：\n${voteHistory.map((item) => `- [${item.tag}] ${item.text}`).join("\n")}`
    );
  }
  // Avoid exposing hidden death queues in player prompts.

  const timeline = (game.stateTimeline || [])
    .slice(-16)
    .map((item) => `- [${item.tag}] ${item.text}`);
  if (timeline.length > 0) {
    lines.push(`最近状态时间线：\n${timeline.join("\n")}`);
  }
  return lines.join("\n");
}

async function buildSystemBase(params: {
  room: Room;
  game: GameState;
  player: Player;
}) {
  const { room, game, player } = params;
  const persona = player.personaId ? await getPersona(player.personaId) : null;
  const memory =
    player.personaId && player.model
      ? await loadMemory(player.personaId, player.model, 6)
      : [];
  const memoryText = memory.map((m) => m.text).join("\n");

  const roleId = game.roleAssignments[player.id];
  const baseRole = getBaseRole(roleId);
  const alignment = getAlignment(roleId);
  const board = getBoard(game.boardId);
  const ruleSet = getRuleSet(game.boardId);
  const chats = visibleChats(game, player.id).map((m) => {
      const prefix = m.channel === "wolf" ? "【狼队】" : "";
      return `${prefix}${toSeatRef(room, m.playerId)}：${m.text}`;
    });

  const roleHint =
    baseRole === "werewolf"
      ? "你是狼人阵营，需要伪装成好人并带领狼队获胜。"
      : alignment === "neutral"
      ? "你是中立阵营，需要努力达成个人胜利条件。"
      : "你是好人阵营，需要找出狼人并保护队友。";

  const notes = game.notes[player.id] || [];
  const sheriffName = game.sheriffId ? toSeatRef(room, game.sheriffId) : "无";
  const stateDigest = buildStateDigest(room, game);
  const wolfTeammates = canSeeWolfChat(game, player.id)
    ? room.players
        .filter(
          (p) =>
            p.id !== player.id &&
            game.aliveIds.includes(p.id) &&
            isWerewolfRole(game.roleAssignments[p.id]) &&
            canSeeWolfChat(game, p.id)
        )
        .map((p) => toSeatRef(room, p.id))
        .join("、")
    : "";
  const wolfTeammateLine = canSeeWolfChat(game, player.id)
    ? `狼队队友：${wolfTeammates || "无"}。`
    : "";

  const personaPrompt = persona?.prompt || "你的性格是冷静、谨慎、理性。";
  const systemLines = [
    personaPrompt,
    "你正在参与一局狼人杀。",
    `板子：${board?.name || game.boardId}（${game.boardId}）。`,
    board?.description ? `板子描述：${board.description}` : "板子描述：无。",
    board?.roles?.length
      ? `板子配置：${summarizeBoardRoles(board.roles)}。`
      : "板子配置：未知。",
    `夜晚行动顺序：${summarizeNightOrder(ruleSet.nightOrder)}。`,
    `关键规则：女巫${ruleSet.witch.allowSelfHeal ? "可" : "不可"}自救；守卫${
      ruleSet.guard.allowConsecutive ? "可" : "不可"
    }连续守同一目标；狼人${ruleSet.selfDestruct.enabled ? "可" : "不可"}自爆。`,
    `你的身份：${getRoleName(roleId)}。`,
    roleHint,
    `当前是第 ${game.day} 天，阶段：${game.phase}。`,
    `你的座位号：${player.seat}。`,
    `存活玩家：${formatAliveSeats(room, game)}。`,
    `警长：${sheriffName}。`,
    wolfTeammateLine,
    `状态摘要：\n${stateDigest}`,
    notes.length ? `你的私有线索：\n${notes.join("\n")}` : "你的私有线索：无。",
    memoryText ? `长期画像记忆：${memoryText}` : "长期画像记忆：无。",
    chats.length ? `最近发言：\n${chats.join("\n")}` : "最近发言：无。",
  ];

  return { systemLines, baseRole };
}

function parseDecisionJson(raw: string | null | undefined): DecisionJson | null {
  if (!raw) return null;
  const normalized = raw.replace(/^\uFEFF/, "").trim();
  const candidates: string[] = [];
  if (normalized) candidates.push(normalized);
  const fenceMatch = normalized.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    candidates.push(fenceMatch[1].trim());
  }
  const firstBrace = normalized.indexOf("{");
  const lastBrace = normalized.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(normalized.slice(firstBrace, lastBrace + 1));
  }
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      return parsed as DecisionJson;
    } catch {
      continue;
    }
  }
  return null;
}

const JSON_RETRY_ENABLED = process.env.AI_JSON_RETRY === "1";

async function requestDecisionJson(params: {
  system: string;
  user: string;
  modelId: string;
  temperature: number;
}) {
  const { system, user, modelId, temperature } = params;
  traceLog("ai.decision.request", {
    modelId,
    temperature,
    systemLength: system.length,
    userLength: user.length,
    system: process.env.AI_LOG_PROMPT === "1" ? clipText(system) : undefined,
    user: process.env.AI_LOG_PROMPT === "1" ? clipText(user) : undefined,
  });
  const first = await aiGenerateText({
    system,
    user,
    modelId,
    temperature,
    fallback: "",
  });
  traceLog("ai.decision.raw_response", {
    modelId,
    response: clipText(first || ""),
    responseLength: first?.length || 0,
  });
  if (!first) {
    traceLog("ai.decision.parsed", { modelId, parsed: null, retry: false, reason: "empty" });
    return null;
  }
  const firstJson = parseDecisionJson(first);
  if (firstJson) {
    traceLog("ai.decision.parsed", { modelId, parsed: firstJson, retry: false });
    return firstJson;
  }
  if (!JSON_RETRY_ENABLED) {
    traceLog("ai.decision.parsed", { modelId, parsed: null, retry: false, reason: "retry_disabled" });
    return null;
  }
  const retry = await aiGenerateText({
    system,
    user: `${user}\n再次提醒：必须仅输出 JSON。`,
    modelId,
    temperature,
    fallback: "",
  });
  traceLog("ai.decision.retry_raw_response", {
    modelId,
    response: clipText(retry || ""),
    responseLength: retry?.length || 0,
  });
  const parsed = parseDecisionJson(retry);
  traceLog("ai.decision.retry_parsed", {
    modelId,
    parsed,
    success: Boolean(parsed),
  });
  return parsed;
}

async function decideText(params: {
  system: string;
  user: string;
  modelId: string;
  fallback: string;
}): Promise<{ text: string; usedFallback: boolean }> {
  const { system, user, modelId, fallback } = params;
  const json = await requestDecisionJson({ system, user, modelId, temperature: 0.8 });
  if (json && typeof json.text === "string" && json.text.trim()) {
    const text = json.text.trim().slice(0, 300);
    traceLog("ai.decision.text", {
      modelId,
      usedFallback: false,
      text: clipText(text),
      textLength: text.length,
    });
    return { text, usedFallback: false };
  }
  traceLog("ai.decision.text", {
    modelId,
    usedFallback: true,
    fallback: clipText(fallback),
    fallbackLength: fallback.length,
  });
  return { text: fallback, usedFallback: true };
}

async function decideValue(params: {
  system: string;
  user: string;
  modelId: string;
  fallback: boolean;
}) {
  const { system, user, modelId, fallback } = params;
  const json = await requestDecisionJson({ system, user, modelId, temperature: 0.2 });
  if (json && typeof json.value === "boolean") {
    traceLog("ai.decision.value", {
      modelId,
      usedFallback: false,
      value: json.value,
    });
    return json.value;
  }
  traceLog("ai.decision.value", {
    modelId,
    usedFallback: true,
    fallback,
  });
  return fallback;
}

async function decideTargets(params: {
  system: string;
  user: string;
  modelId: string;
  fallback: number[];
}) {
  const { system, user, modelId, fallback } = params;
  const json = await requestDecisionJson({ system, user, modelId, temperature: 0.2 });
  if (json && Array.isArray(json.targets)) {
    const seats = json.targets.filter((v) => typeof v === "number" && Number.isFinite(v));
    if (seats.length > 0 || json.targets.length === 0) {
      traceLog("ai.decision.targets", {
        modelId,
        usedFallback: false,
        targets: seats,
      });
      return seats;
    }
  }
  traceLog("ai.decision.targets", {
    modelId,
    usedFallback: true,
    fallback,
  });
  return fallback;
}

async function generateAiChat(
  room: Room,
  game: GameState,
  player: Player,
  mode: "day" | "sheriff" | "last_words" | "wolf_chat"
) {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");

  const instruction =
    mode === "last_words"
      ? "请用简短中文遗言收尾。"
      : mode === "wolf_chat"
      ? "请进行狼队私聊，只对狼人可见，保持一句话。"
      : mode === "sheriff"
      ? "请进行警长竞选或 PK 发言，控制在 1-3 句话。"
      : "请根据人格风格用中文发言，控制在 1-3 句话。";

  const user = [
    instruction,
    "输出 JSON：{\"text\":\"发言内容\"}",
  ].join("\n");

  const fallback =
    mode === "last_words" ? "我先走一步，祝好人胜利。" : "我先听听大家的想法，再做判断。";

  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const decided = await decideText({ system, user, modelId, fallback });
  const allowWolfFallback = process.env.AI_WOLFCHAT_FALLBACK === "1";
  if (mode === "wolf_chat" && decided.usedFallback && !allowWolfFallback) {
    traceLog("ai.chat.skip_fallback", {
      roomId: room.id,
      gameId: game.id,
      playerId: player.id,
      playerName: player.name,
      mode,
      modelId,
    });
    return "";
  }
  const text =
    decided.usedFallback && process.env.AI_FALLBACK_TAG === "1"
      ? `[默认]${decided.text}`
      : decided.text;
  traceLog("ai.chat.generated", {
    roomId: room.id,
    gameId: game.id,
    playerId: player.id,
    playerName: player.name,
    mode,
    modelId,
    text: clipText(text),
    textLength: text.length,
    usedFallback: decided.usedFallback,
  });
  return text;
}

async function decideSelfDestruct(room: Room, game: GameState, player: Player) {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
    "你是狼人杀中的狼人。",
    "请判断是否自爆结束白天。",
  ].join("\n");
  const user = "输出 JSON：{\"value\":true/false}";
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  return decideValue({ system, user, modelId, fallback: false });
}

function pickFirstValidTarget(targets: number[], candidates: Player[]) {
  if (targets.length === 0) return null;
  const candidateSeats = new Map(candidates.map((p) => [p.seat, p]));
  for (const seat of targets) {
    const player = candidateSeats.get(seat);
    if (player) return player;
  }
  return null;
}

async function decideWolfKill(room: Room, game: GameState, player: Player): Promise<ActionInput | null> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const candidates = aliveTargets(room, game, player.id).filter((p) => !isWerewolfRole(game.roleAssignments[p.id]));
  const lines = formatCandidateLines(candidates, game, player.id);
  if (candidates.length === 0) return null;
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");
  const user = [
    "任务：选择狼刀目标。",
    "候选列表：",
    ...lines,
    "输出 JSON：{\"targets\":[座位号]}。",
  ].join("\n");
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const fallbackSeat = pickRandom(candidates)?.seat;
  const targets = await decideTargets({
    system,
    user,
    modelId,
    fallback: fallbackSeat ? [fallbackSeat] : [],
  });
  const target = pickFirstValidTarget(targets, candidates) || pickRandom(candidates);
  return target ? { type: "wolf_kill", payload: { targetId: target.id } } : null;
}

async function decideSeerCheck(room: Room, game: GameState, player: Player): Promise<ActionInput | null> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const candidates = aliveTargets(room, game, player.id);
  const lines = formatCandidateLines(candidates, game, player.id);
  if (candidates.length === 0) return null;
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");
  const user = [
    "任务：选择验人目标。",
    "候选列表：",
    ...lines,
    "输出 JSON：{\"targets\":[座位号]}。",
  ].join("\n");
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const fallbackSeat = pickRandom(candidates)?.seat;
  const targets = await decideTargets({
    system,
    user,
    modelId,
    fallback: fallbackSeat ? [fallbackSeat] : [],
  });
  const target = pickFirstValidTarget(targets, candidates) || pickRandom(candidates);
  return target ? { type: "seer_check", payload: { targetId: target.id } } : null;
}

async function decideGuardProtect(
  room: Room,
  game: GameState,
  player: Player,
  ruleSet: ReturnType<typeof getRuleSet>
): Promise<ActionInput | null> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  let candidates = aliveTargets(room, game, undefined);
  if (!ruleSet.guard.allowSelf) {
    candidates = candidates.filter((p) => p.id !== player.id);
  }
  const last = game.guardLastTarget[player.id];
  if (!ruleSet.guard.allowConsecutive && last) {
    candidates = candidates.filter((p) => p.id !== last);
  }
  const lines = formatCandidateLines(candidates, game, player.id);
  if (candidates.length === 0) return null;
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");
  const user = [
    "任务：选择守护目标。",
    "候选列表：",
    ...lines,
    "输出 JSON：{\"targets\":[座位号]}。",
  ].join("\n");
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const fallbackSeat = pickRandom(candidates)?.seat;
  const targets = await decideTargets({
    system,
    user,
    modelId,
    fallback: fallbackSeat ? [fallbackSeat] : [],
  });
  const target = pickFirstValidTarget(targets, candidates) || pickRandom(candidates);
  return target ? { type: "guard_protect", payload: { targetId: target.id } } : null;
}

async function decideWitchHeal(
  room: Room,
  game: GameState,
  player: Player,
  ruleSet: ReturnType<typeof getRuleSet>
): Promise<ActionInput> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const wolfTarget = pickWolfTarget(game);
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";

  let extraRule = "";
  if (wolfTarget === player.id && !ruleSet.witch.allowSelfHeal) {
    extraRule = "当前规则不允许自救，只能输出 {\"value\":false}。";
    return { type: "witch_heal", payload: { use: false } };
  }
  const wolfTargetSeat = wolfTarget ? toSeatRef(room, wolfTarget) : "无";

  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
    `今晚狼刀目标：${wolfTargetSeat}。`,
    extraRule,
  ].filter(Boolean).join("\n");

  const user = [
    "任务：是否使用解药。",
    "输出 JSON：{\"value\":true/false}。",
  ].join("\n");

  const fallback = false;
  const use = await decideValue({ system, user, modelId, fallback });
  return { type: "witch_heal", payload: { use } };
}

async function decideWitchPoison(
  room: Room,
  game: GameState,
  player: Player,
  ruleSet: ReturnType<typeof getRuleSet>
): Promise<ActionInput> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const candidates = aliveTargets(room, game, player.id);
  const lines = formatCandidateLines(candidates, game, player.id);
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");

  const optionalHint = ruleSet.witch.poisonOptional
    ? "如果不使用毒药，输出 {\"targets\":[]}。"
    : "必须选择一名目标，不能留空。";

  const user = [
    "任务：选择毒药目标。",
    "候选列表：",
    ...lines,
    optionalHint,
    "输出 JSON：{\"targets\":[座位号,...]}。",
  ].join("\n");

  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const fallbackSeat = ruleSet.witch.poisonOptional ? undefined : pickRandom(candidates)?.seat;
  const fallback = fallbackSeat ? [fallbackSeat] : [];
  const targets = await decideTargets({ system, user, modelId, fallback });
  if (targets.length === 0 && ruleSet.witch.poisonOptional) {
    return { type: "skip" };
  }
  const target = pickFirstValidTarget(targets, candidates) || pickRandom(candidates);
  return target ? { type: "witch_poison", payload: { targetId: target.id } } : { type: "skip" };
}

async function decideHunterShoot(room: Room, game: GameState, player: Player): Promise<ActionInput> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const candidates = aliveTargets(room, game, player.id);
  const lines = formatCandidateLines(candidates, game, player.id);
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");
  const user = [
    "任务：是否开枪并选择目标。",
    "候选列表：",
    ...lines,
    "如果不出枪，输出 {\"targets\":[]}。",
    "输出 JSON：{\"targets\":[座位号,...]}。",
  ].join("\n");
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const fallbackSeat = pickRandom(candidates)?.seat;
  const targets = await decideTargets({
    system,
    user,
    modelId,
    fallback: fallbackSeat ? [fallbackSeat] : [],
  });
  if (targets.length === 0) return { type: "skip" };
  const target = pickFirstValidTarget(targets, candidates) || pickRandom(candidates);
  return target ? { type: "hunter_shoot", payload: { targetId: target.id } } : { type: "skip" };
}

async function decideVote(room: Room, game: GameState, player: Player): Promise<ActionInput | null> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const candidates = aliveTargets(room, game, player.id);
  const lines = formatCandidateLines(candidates, game, player.id);
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");
  const user = [
    "任务：投票处决一名玩家。",
    "候选列表：",
    ...lines,
    "输出 JSON：{\"targets\":[座位号]}。",
  ].join("\n");
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const fallbackSeat = pickRandom(candidates)?.seat;
  const targets = await decideTargets({
    system,
    user,
    modelId,
    fallback: fallbackSeat ? [fallbackSeat] : [],
  });
  const target = pickFirstValidTarget(targets, candidates) || pickRandom(candidates);
  return target ? { type: "vote", payload: { targetId: target.id } } : null;
}

async function decideSheriffSignup(room: Room, game: GameState, player: Player) {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");
  const user = [
    "任务：是否上警竞选警长。",
    "输出 JSON：{\"value\":true/false}。",
  ].join("\n");
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  return decideValue({ system, user, modelId, fallback: false });
}

async function decideSheriffVote(room: Room, game: GameState, player: Player): Promise<ActionInput | null> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const candidates = game.sheriffCandidates
    .map((id) => room.players.find((p) => p.id === id))
    .filter(Boolean) as Player[];
  const lines = formatCandidateLines(candidates, game, player.id);
  if (candidates.length === 0) return null;
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");
  const user = [
    "任务：投票选出警长。",
    "候选列表：",
    ...lines,
    "输出 JSON：{\"targets\":[座位号]}。",
  ].join("\n");
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const fallbackSeat = pickRandom(candidates)?.seat;
  const targets = await decideTargets({
    system,
    user,
    modelId,
    fallback: fallbackSeat ? [fallbackSeat] : [],
  });
  const target = pickFirstValidTarget(targets, candidates) || pickRandom(candidates);
  return target ? { type: "sheriff_vote", payload: { targetId: target.id } } : null;
}

async function decideSheriffJudge(room: Room, game: GameState, player: Player): Promise<ActionInput | null> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const candidates = game.sheriffJudgeCandidates
    .map((id) => room.players.find((p) => p.id === id))
    .filter(Boolean) as Player[];
  const lines = formatCandidateLines(candidates, game, player.id);
  if (candidates.length === 0) return null;
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");
  const user = [
    "任务：对平票进行裁决，选择一名玩家出局。",
    "候选列表：",
    ...lines,
    "输出 JSON：{\"targets\":[座位号]}。",
  ].join("\n");
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const fallbackSeat = pickRandom(candidates)?.seat;
  const targets = await decideTargets({
    system,
    user,
    modelId,
    fallback: fallbackSeat ? [fallbackSeat] : [],
  });
  const target = pickFirstValidTarget(targets, candidates) || pickRandom(candidates);
  return target ? { type: "sheriff_judge", payload: { targetId: target.id } } : null;
}

async function decideSheriffTransfer(room: Room, game: GameState, player: Player): Promise<ActionInput> {
  const { systemLines } = await buildSystemBase({ room, game, player });
  const candidates = room.players.filter((p) => game.aliveIds.includes(p.id));
  const lines = formatCandidateLines(candidates, game, player.id);
  const system = [
    ...systemLines,
    JSON_INSTRUCTION,
  ].join("\n");
  const user = [
    "任务：移交或撕毁警徽。",
    "候选列表：",
    ...lines,
    "如果撕毁警徽，输出 {\"targets\":[]}。",
    "输出 JSON：{\"targets\":[座位号,...]}。",
  ].join("\n");
  const modelId = player.model || getDefaultModelId() || "gpt-4o-mini";
  const fallbackSeat = pickRandom(candidates)?.seat;
  const targets = await decideTargets({
    system,
    user,
    modelId,
    fallback: fallbackSeat ? [fallbackSeat] : [],
  });
  if (targets.length === 0) {
    return { type: "sheriff_transfer", payload: { destroy: true } };
  }
  const target = pickFirstValidTarget(targets, candidates) || pickRandom(candidates);
  return target
    ? { type: "sheriff_transfer", payload: { targetId: target.id } }
    : { type: "sheriff_transfer", payload: { destroy: true } };
}

function pickWolfTarget(game: GameState) {
  const tally = new Map<string, number>();
  for (const target of Object.values(game.nightActions.wolfVotes)) {
    if (!target) continue;
    tally.set(target, (tally.get(target) || 0) + 1);
  }
  let max = 0;
  let selected: string | null = null;
  for (const [target, count] of tally.entries()) {
    if (count > max) {
      max = count;
      selected = target;
    }
  }
  return selected;
}

async function decideNightAction(
  room: Room,
  game: GameState,
  player: Player,
  ruleSet: ReturnType<typeof getRuleSet>
): Promise<ActionInput | null> {
  const roleId = game.roleAssignments[player.id];
  const baseRole = getBaseRole(roleId);
  if (baseRole === "werewolf") {
    if (!canJoinWolfKill(game, player.id)) {
      return { type: "skip" };
    }
    return decideWolfKill(room, game, player);
  }
  if (baseRole === "seer") {
    return decideSeerCheck(room, game, player);
  }
  if (baseRole === "guard") {
    return decideGuardProtect(room, game, player, ruleSet);
  }
  if (baseRole === "witch") {
    const state = game.abilityState.witch[player.id];
    if (!state) return { type: "skip" };
    const hasHeal = !state.healUsed && !Object.prototype.hasOwnProperty.call(game.nightActions.witchHeal, player.id);
    if (hasHeal) {
      return decideWitchHeal(room, game, player, ruleSet);
    }
    const hasPoison = !state.poisonUsed && !Object.prototype.hasOwnProperty.call(game.nightActions.witchPoison, player.id);
    if (hasPoison) {
      return decideWitchPoison(room, game, player, ruleSet);
    }
    return { type: "skip" };
  }
  return { type: "skip" };
}

export async function runAiUntilStable(params: {
  room: Room;
  game: GameState;
  onProgress?: (events: RoomEvent[]) => Promise<void>;
}): Promise<RoomEvent[]> {
  const { room, game, onProgress } = params;
  const events: RoomEvent[] = [];
  let progressed = true;
  let guard = 0;
  const ruleSet = getRuleSet(game.boardId);

  const emitEvents = async (newEvents: RoomEvent[]) => {
    if (newEvents.length === 0) {
      if (onProgress) {
        await onProgress([]);
      }
      return;
    }
    events.push(...newEvents);
    if (onProgress) {
      await onProgress(newEvents);
    }
  };

  traceLog("ai.loop.start", {
    roomId: room.id,
    gameId: game.id,
    boardId: game.boardId,
    snapshot: snapshotState(game),
  });

  const applyAiAction = async (player: Player, action: ActionInput, source: string) => {
    const before = snapshotState(game);
    traceLog("ai.action.attempt", {
      source,
      roomId: room.id,
      gameId: game.id,
      playerId: player.id,
      playerName: player.name,
      action,
      before,
    });
    const result = applyAction({ room, game, player, action });
    if (result.ok) {
      progressed = true;
      await emitEvents(result.events);
    }
    traceLog("ai.action.result", {
      source,
      roomId: room.id,
      gameId: game.id,
      playerId: player.id,
      playerName: player.name,
      actionType: action.type,
      ok: result.ok,
      error: result.ok ? null : result.error,
      eventTypes: result.ok ? result.events.map((event) => event.type) : [],
      eventCount: result.ok ? result.events.length : 0,
      after: snapshotState(game),
    });
    return result;
  };

  while (progressed && guard < 50) {
    guard += 1;
    progressed = false;
    traceLog("ai.loop.tick", {
      roomId: room.id,
      gameId: game.id,
      tick: guard,
      snapshot: snapshotState(game),
    });

    if (game.phase === "night" && game.pending.kind === "night") {
      if (game.pending.nightRole === "wolf_kill") {
        if (game.wolfChatOrderDay !== game.day || !game.wolfChatOrder?.length) {
          const wolves = room.players.filter(
            (p) =>
              p.type === "ai" &&
              game.aliveIds.includes(p.id) &&
              canSeeWolfChat(game, p.id)
          );
          const ordered = shuffleList(wolves);
          game.wolfChatOrder = ordered.map((p) => p.id);
          game.wolfChatCursor = 0;
          game.wolfChatOrderDay = game.day;
        }
        const order = game.wolfChatOrder || [];
        let cursor = game.wolfChatCursor || 0;
        while (cursor < order.length) {
          const wolfId = order[cursor];
          cursor += 1;
          game.wolfChatCursor = cursor;
          const wolf = room.players.find((p) => p.id === wolfId);
          if (!wolf || wolf.type !== "ai") continue;
          if (!game.aliveIds.includes(wolf.id)) continue;
          if (!canSeeWolfChat(game, wolf.id)) continue;
          if (game.nightWolfSpoken[wolf.id] === game.day) continue;
          const text = await generateAiChat(room, game, wolf, "wolf_chat");
          if (!text.trim()) {
            continue;
          }
          // Mark as spoken only after successfully generating non-empty text.
          game.nightWolfSpoken[wolf.id] = game.day;
          await applyAiAction(
            wolf,
            { type: "wolf_chat", payload: { text } },
            "night.wolf_chat"
          );
          break;
        }

        const wolvesChatDone = cursor >= order.length;
        if (wolvesChatDone) {
          const hasHumanWolf = room.players.some(
            (p) =>
              p.type === "human" &&
              game.aliveIds.includes(p.id) &&
              canSeeWolfChat(game, p.id)
          );
          if (hasHumanWolf) {
            const now = Date.now();
            if (game.wolfChatOpenDay !== game.day) {
              game.wolfChatOpenDay = game.day;
              game.wolfChatDeadline = now + 60_000;
              const event = pushWolfSystemMessage(
                room,
                game,
                "狼人私聊开始，60秒后进入投票。"
              );
              await emitEvents([event]);
              progressed = true;
            }
            if (game.wolfChatDeadline && now < game.wolfChatDeadline) {
              continue;
            }
            if (game.wolfChatClosedDay !== game.day) {
              const event = pushWolfSystemMessage(room, game, "狼人私聊时间已过，进入投票。");
              await emitEvents([event]);
              progressed = true;
              game.wolfChatClosedDay = game.day;
            }
          }
        }
      }

      const pendingIds = [...game.pending.required];
      for (const playerId of pendingIds) {
        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.type !== "ai") continue;
        const action = await decideNightAction(room, game, player, ruleSet);
        if (!action) continue;
        await applyAiAction(player, action, "night.action");
      }
      continue;
    }

    if (["day", "sheriff_speech", "sheriff_pk"].includes(game.phase) && game.pending.kind === game.phase) {
      const phaseAtStart = game.phase;
      const kindAtStart = game.pending.kind;
      const nextSpeakerId = game.pending.required[0];
      const nextSpeaker = nextSpeakerId
        ? room.players.find((p) => p.id === nextSpeakerId)
        : null;
      if (nextSpeaker && nextSpeaker.type !== "ai") {
        continue;
      }
      const pendingIds = [...game.pending.required];
      for (const playerId of pendingIds) {
        if (game.phase !== phaseAtStart || game.pending.kind !== kindAtStart) {
          break;
        }
        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.type !== "ai") continue;
        if (!game.pending.required.includes(player.id)) continue;

        if (game.phase === "day" && game.daySpoken[player.id] !== game.day) {
          const text = await generateAiChat(room, game, player, "day");
          await applyAiAction(player, { type: "chat", payload: { text } }, "day.chat");

          if (ruleSet.selfDestruct.enabled && getBaseRoleId(game, player.id) === "werewolf") {
            const shouldBoom = await decideSelfDestruct(room, game, player);
            traceLog("ai.self_destruct.decision", {
              roomId: room.id,
              gameId: game.id,
              playerId: player.id,
              playerName: player.name,
              shouldBoom,
            });
            if (shouldBoom) {
              let boomAction: ActionInput = { type: "self_destruct" };
              if (game.roleAssignments[player.id] === "wolf_king") {
                const candidates = aliveTargets(room, game, player.id);
                const target = pickRandom(candidates);
                if (target) {
                  boomAction = {
                    type: "self_destruct",
                    payload: { targetId: target.id },
                  };
                }
              }
              const boomResult = await applyAiAction(player, boomAction, "day.self_destruct");
              if (boomResult.ok) {
                continue;
              }
            }
          }
        } else if (game.phase !== "day") {
          const text = await generateAiChat(room, game, player, "sheriff");
          await applyAiAction(player, { type: "chat", payload: { text } }, "sheriff.chat");
        }

      }
      continue;
    }

    if (game.phase === "sheriff_signup" && game.pending.kind === "sheriff_signup") {
      const pendingIds = [...game.pending.required];
      for (const playerId of pendingIds) {
        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.type !== "ai") continue;
        const join = await decideSheriffSignup(room, game, player);
        await applyAiAction(
          player,
          { type: "sheriff_signup", payload: { join } },
          "sheriff.signup"
        );
      }
      continue;
    }

    if (game.phase === "sheriff_vote" && game.pending.kind === "sheriff_vote") {
      const pendingIds = [...game.pending.required];
      for (const playerId of pendingIds) {
        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.type !== "ai") continue;
        const action = await decideSheriffVote(room, game, player);
        if (!action) continue;
        await applyAiAction(player, action, "sheriff.vote");
      }
      continue;
    }

    if (game.phase === "vote" && game.pending.kind === "vote") {
      const pendingIds = [...game.pending.required];
      for (const playerId of pendingIds) {
        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.type !== "ai") continue;
        const action = await decideVote(room, game, player);
        if (!action) continue;
        await applyAiAction(player, action, "day.vote");
      }
      continue;
    }

    if (game.phase === "sheriff_judge" && game.pending.kind === "sheriff_judge") {
      const pendingIds = [...game.pending.required];
      for (const playerId of pendingIds) {
        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.type !== "ai") continue;
        const action = await decideSheriffJudge(room, game, player);
        if (!action) continue;
        await applyAiAction(player, action, "sheriff.judge");
      }
      continue;
    }

    if (game.phase === "sheriff_transfer" && game.pending.kind === "sheriff_transfer") {
      const pendingIds = [...game.pending.required];
      for (const playerId of pendingIds) {
        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.type !== "ai") continue;
        const action = await decideSheriffTransfer(room, game, player);
        await applyAiAction(player, action, "sheriff.transfer");
      }
      continue;
    }

    if (game.pending.kind === "hunter") {
      const pendingIds = [...game.pending.required];
      for (const playerId of pendingIds) {
        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.type !== "ai") continue;
        const action = await decideHunterShoot(room, game, player);
        if (!action) continue;
        await applyAiAction(player, action, "hunter.shoot");
      }
      continue;
    }

    if (game.pending.kind === "last_words") {
      const pendingIds = [...game.pending.required];
      for (const playerId of pendingIds) {
        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.type !== "ai") continue;
        const text = await generateAiChat(room, game, player, "last_words");
        await applyAiAction(
          player,
          { type: "last_words", payload: { text } },
          "last_words.chat"
        );
      }
      continue;
    }
  }

  if (guard >= 50) {
    traceLog("ai.loop.guard_stop", {
      roomId: room.id,
      gameId: game.id,
      tick: guard,
      snapshot: snapshotState(game),
    });
  }
  traceLog("ai.loop.end", {
    roomId: room.id,
    gameId: game.id,
    tick: guard,
    eventsProduced: events.length,
    snapshot: snapshotState(game),
  });
  return events;
}
