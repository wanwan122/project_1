import { Board } from "../boards";
import { newId } from "../ids";
import { traceLog } from "../trace";
import {
  ActionInput,
  BaseRoleId,
  ChatMessage,
  GameState,
  NightStepId,
  PendingDeathDetail,
  PhaseId,
  Player,
  PostDeathCause,
  Room,
  RoomEvent,
  RoleId,
} from "../types";
import { getRuleSet } from "./rulesets";
import {
  canJoinWolfKill,
  canSeeWolfChat,
  getAlignment,
  getBaseRole,
  getRoleName,
  isWerewolfRole,
} from "./roles/registry";

export type { ActionInput } from "../types";

function clipText(text: string, max = 800) {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}...[truncated:${text.length - max}]`;
}

function sanitizeAction(action: ActionInput) {
  if (!action.payload) return { type: action.type };
  const payload = { ...action.payload };
  if (typeof payload.text === "string") {
    payload.text = clipText(payload.text);
  }
  return {
    type: action.type,
    payload,
  };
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
    aliveIds: [...game.aliveIds],
    sheriffId: game.sheriffId,
    sheriffRound: game.sheriffRound,
    sheriffCandidates: [...game.sheriffCandidates],
    pendingDeaths: [...(game.pendingDeaths || [])],
    pendingDeathDetails: [...(game.pendingDeathDetails || [])],
  };
}

function shuffle<T>(items: T[]) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makeSystemEvent(text: string): RoomEvent {
  traceLog("engine.system_event", { text });
  return { type: "system", data: { ts: Date.now(), text } };
}

function makePhaseEvent(phase: PhaseId, day: number): RoomEvent {
  traceLog("engine.phase_event", { phase, day });
  return { type: "phase", data: { ts: Date.now(), phase, day } };
}

function getNightStepNarration(step: NightStepId) {
  if (step === "seer_check") {
    return "预言家请睁眼，请选择一名玩家进行查验。";
  }
  if (step === "wolf_kill") {
    return "狼人请睁眼，请选择今晚的袭击目标。";
  }
  if (step === "guard") {
    return "守卫请睁眼，请选择守护目标。";
  }
  if (step === "witch") {
    return "女巫请睁眼，请决定是否使用解药与毒药。";
  }
  if (step === "psychic_peek") {
    return "通灵师请睁眼，请查验一名玩家身份。";
  }
  if (step === "gargoyle_check") {
    return "石像鬼请睁眼，请查验一名玩家身份。";
  }
  if (step === "mirror_check") {
    return "魔镜少女请睁眼，请查验一名玩家身份。";
  }
  if (step === "dancer_select") {
    return "舞者请睁眼，请选择共舞目标。";
  }
  if (step === "miracle_give") {
    return "奇迹商人请睁眼，请选择幸运儿并进行交易。";
  }
  if (step === "wild_child_pick") {
    return "野孩子请睁眼，请选择你的榜样。";
  }
  if (step === "cupid_link") {
    return "丘比特请睁眼，请选择连线对象。";
  }
  if (step === "admirer_link") {
    return "迷妹请睁眼，请选择心仪对象。";
  }
  if (step === "dreamer_peek") {
    return "梦魇者请睁眼，请进行窥视。";
  }
  if (step === "crow_mark") {
    return "乌鸦请睁眼，请选择标记目标。";
  }
  if (step === "wolf_shaman_check") {
    return "狼巫请睁眼，请查验目标。";
  }
  if (step === "nightmare_block") {
    return "梦魇请睁眼，请选择封锁目标。";
  }
  if (step === "time_queen_kill") {
    return "时空女王请睁眼，请选择击杀目标。";
  }
  return "";
}

function makeChatEvent(message: ChatMessage): RoomEvent {
  if (message.channel === "wolf") {
    return { type: "wolf_chat", data: message };
  }
  return { type: "chat", data: message };
}

function pushPublicSystemMessage(room: Room, game: GameState, text: string): RoomEvent {
  traceLog("engine.system_event", { text });
  const message: ChatMessage = {
    id: newId("chat"),
    ts: Date.now(),
    roomId: room.id,
    playerId: "system",
    playerName: "系统",
    speakerType: "system",
    channel: "public",
    text,
  };
  game.transcript.push(message);
  return makeChatEvent(message);
}

function isAlive(game: GameState, playerId: string) {
  return game.aliveIds.includes(playerId);
}

function getRole(game: GameState, playerId: string): RoleId {
  return game.roleAssignments[playerId];
}

function getBaseRoleId(game: GameState, playerId: string): BaseRoleId {
  return getBaseRole(getRole(game, playerId));
}

function alivePlayers(room: Room, game: GameState) {
  return room.players.filter((p) => isAlive(game, p.id));
}

function orderBySeat(room: Room, ids: string[]) {
  return ids
    .map((id) => ({ id, seat: room.players.find((p) => p.id === id)?.seat ?? 0 }))
    .sort((a, b) => a.seat - b.seat)
    .map((item) => item.id);
}

function orderBySeatWithRandomStart(room: Room, ids: string[]) {
  const ordered = orderBySeat(room, ids);
  if (ordered.length <= 1) {
    return { ordered, startId: ordered[0] };
  }
  const startIndex = Math.floor(Math.random() * ordered.length);
  const startId = ordered[startIndex];
  const rotated = ordered.slice(startIndex).concat(ordered.slice(0, startIndex));
  return { ordered: rotated, startId };
}

function syncRoomPlayers(room: Room, game: GameState) {
  room.players = room.players.map((player) => ({
    ...player,
    alive: isAlive(game, player.id),
  }));
}

function getPlayerName(room: Room, playerId: string) {
  return room.players.find((p) => p.id === playerId)?.name || playerId;
}

function getSeatRef(room: Room, playerId: string) {
  const seat = room.players.find((p) => p.id === playerId)?.seat;
  return seat ? `${seat}号` : playerId;
}

function getPlayerIdBySeat(room: Room, seat: number) {
  return room.players.find((p) => p.seat === seat)?.id || null;
}

function recordStateTimeline(game: GameState, room: Room, tag: string, text: string) {
  if (!game.stateTimeline) game.stateTimeline = [];
  game.stateTimeline.push({
    ts: Date.now(),
    tag,
    text,
  });
  if (game.stateTimeline.length > 240) {
    game.stateTimeline = game.stateTimeline.slice(-240);
  }
  traceLog("engine.state_timeline", { tag, text });
}

function toBoolean(value: any): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

function getBooleanPayload(payload: any, fallbackKey: string) {
  const direct = toBoolean(payload?.value);
  if (direct !== null) return direct;
  const fallback = toBoolean(payload?.[fallbackKey]);
  if (fallback !== null) return fallback;
  return false;
}

function getTargetIdFromPayload(room: Room, payload: any) {
  if (!payload) return null;
  if (typeof payload.targetId === "string") return payload.targetId;
  if (Array.isArray(payload.targets) && payload.targets.length > 0) {
    const seat = Number(payload.targets[0]);
    if (!Number.isFinite(seat)) return null;
    return getPlayerIdBySeat(room, seat);
  }
  return null;
}

function ensureNotes(game: GameState, playerId: string) {
  if (!game.notes[playerId]) game.notes[playerId] = [];
}

function hasOwn(obj: Record<string, any>, key: string) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

const HUNTER_TRIGGER_CAUSES = new Set<PendingDeathDetail["cause"]>(["wolf_kill", "vote"]);

const DEATH_CAUSE_PRIORITY: Record<PendingDeathDetail["cause"], number> = {
  wolf_kill: 1,
  vote: 2,
  self_destruct: 3,
  wolf_king_take: 4,
  hunter_shoot: 5,
  poison: 6,
};

function isSheriffElectionPhase(phase: PhaseId): phase is "sheriff_signup" | "sheriff_speech" | "sheriff_vote" | "sheriff_pk" {
  return (
    phase === "sheriff_signup" ||
    phase === "sheriff_speech" ||
    phase === "sheriff_vote" ||
    phase === "sheriff_pk"
  );
}

function isWolfKing(roleId: RoleId) {
  return roleId === "wolf_king";
}

function supportsSheriffDoubleExplosion(game: GameState) {
  return game.boardId === "wolf_king_12";
}

function normalizeDeathDetails(details: PendingDeathDetail[]) {
  const ordered = new Map<string, PendingDeathDetail>();
  for (const detail of details) {
    const prev = ordered.get(detail.playerId);
    if (!prev) {
      ordered.set(detail.playerId, detail);
      continue;
    }
    if (DEATH_CAUSE_PRIORITY[detail.cause] >= DEATH_CAUSE_PRIORITY[prev.cause]) {
      ordered.set(detail.playerId, detail);
    }
  }
  return [...ordered.values()];
}

function applyDeathDetails(game: GameState, details: PendingDeathDetail[]) {
  const normalized = normalizeDeathDetails(details).filter((detail) => game.aliveIds.includes(detail.playerId));
  const deadIds = applyDeaths(
    game,
    normalized.map((detail) => detail.playerId)
  );
  const causeMap = new Map(normalized.map((detail) => [detail.playerId, detail.cause]));
  return deadIds.map((playerId) => ({
    playerId,
    cause: causeMap.get(playerId) || "wolf_kill",
  })) as PendingDeathDetail[];
}

function mergePendingDeathDetails(game: GameState, details: PendingDeathDetail[]) {
  const current = game.pendingDeathDetails || [];
  game.pendingDeathDetails = normalizeDeathDetails([...current, ...details]);
  game.pendingDeaths = game.pendingDeathDetails.map((item) => item.playerId);
}

function causeMapFromDetails(details: PendingDeathDetail[] | undefined) {
  return new Map((details || []).map((detail) => [detail.playerId, detail.cause]));
}

function fallbackHunterCause(flowCause: PostDeathCause | undefined): PendingDeathDetail["cause"] | null {
  if (flowCause === "vote") return "vote";
  if (flowCause === "night") return "wolf_kill";
  return null;
}

function shouldHunterTriggerByCause(cause: PendingDeathDetail["cause"] | null | undefined) {
  if (!cause) return false;
  return HUNTER_TRIGGER_CAUSES.has(cause);
}

function clearSheriffElectionState(game: GameState) {
  game.sheriffId = undefined;
  game.sheriffCandidates = [];
  game.sheriffVotes = {};
  game.sheriffRound = 1;
  game.sheriffJudgeCandidates = [];
  game.sheriffElectionResume = undefined;
}

export function createGame(room: Room, board: Board): { game: GameState; events: RoomEvent[] } {
  const gameId = newId("game");
  const shuffledPlayers = shuffle(room.players);
  const shuffledRoles = shuffle(board.roles);
  const roleAssignments: Record<string, RoleId> = {};

  shuffledPlayers.forEach((player, index) => {
    roleAssignments[player.id] = shuffledRoles[index];
  });

  const aliveIds = room.players.map((player) => player.id);

  const abilityState = {
    witch: {} as Record<string, { healUsed: boolean; poisonUsed: boolean; selfHealUsed: boolean }>,
    hunter: {} as Record<string, { canShoot: boolean }>,
  };

  const guardLastTarget: Record<string, string | null> = {};

  for (const player of room.players) {
    const role = roleAssignments[player.id];
    const baseRole = getBaseRole(role);
    if (baseRole === "witch") {
      abilityState.witch[player.id] = { healUsed: false, poisonUsed: false, selfHealUsed: false };
    }
    if (baseRole === "hunter") {
      abilityState.hunter[player.id] = { canShoot: true };
    }
    if (baseRole === "guard") {
      guardLastTarget[player.id] = null;
    }
  }

  const game: GameState = {
    id: gameId,
    roomId: room.id,
    boardId: board.id,
    phase: "night",
    day: 0,
    aliveIds,
    roleAssignments,
    nightActions: {
      wolfVotes: {},
      seerChecks: {},
      guardProtects: {},
      witchHeal: {},
      witchPoison: {},
      cupidLinks: {},
      admirerLinks: {},
      wildChildPicks: {},
      miracleGives: {},
      dreamerPeeks: {},
      crowMarks: {},
      wolfShamanChecks: {},
      nightmareBlocks: {},
      timeQueenKills: {},
      gargoyleChecks: {},
      mirrorChecks: {},
      dancerSelects: {},
    },
    voteActions: {},
    sheriffCandidates: [],
    sheriffVotes: {},
    sheriffRound: 1,
    sheriffJudgeCandidates: [],
    sheriffExplosionCount: 0,
    abilityState,
    guardLastTarget,
    notes: {},
    daySpoken: {},
    nightWolfSpoken: {},
    wolfChatOrderDay: undefined,
    wolfChatOrder: [],
    wolfChatCursor: 0,
    wolfChatIds: [],
    pendingDeaths: [],
    pendingDeathDetails: [],
    deferredFirstNightDeaths: [],
    deferredFirstNightSourceDay: undefined,
    pendingLastWordsIds: [],
    stateTimeline: [],
    pending: {
      kind: "night",
      required: [],
      nightIndex: -1,
    },
    transcript: [],
  };

  const ruleSet = getRuleSet(board.id);
  const events = startNight(game, room, ruleSet);
  recordStateTimeline(game, room, "game_start", `开局，进入第${game.day}天夜晚。`);

  return { game, events };
}

function clearNightActions(game: GameState) {
  game.nightActions = {
    wolfVotes: {},
    seerChecks: {},
    guardProtects: {},
    witchHeal: {},
    witchPoison: {},
    cupidLinks: {},
    admirerLinks: {},
    wildChildPicks: {},
    miracleGives: {},
    dreamerPeeks: {},
    crowMarks: {},
    wolfShamanChecks: {},
    nightmareBlocks: {},
    timeQueenKills: {},
    gargoyleChecks: {},
    mirrorChecks: {},
    dancerSelects: {},
  };
}

function countVotes(
  votes: Record<string, string | null>,
  weightByVoter?: (voterId: string) => number
) {
  const tally = new Map<string, number>();
  for (const [voter, target] of Object.entries(votes)) {
    if (!target) continue;
    const weight = weightByVoter ? weightByVoter(voter) : 1;
    tally.set(target, (tally.get(target) || 0) + weight);
  }
  return tally;
}

function selectTopTarget(tally: Map<string, number>) {
  let max = 0;
  let winners: string[] = [];
  for (const [target, count] of tally.entries()) {
    if (count > max) {
      max = count;
      winners = [target];
    } else if (count === max) {
      winners.push(target);
    }
  }
  if (winners.length !== 1) return null;
  return winners[0];
}

function selectTopTargets(tally: Map<string, number>) {
  let max = 0;
  let winners: string[] = [];
  for (const [target, count] of tally.entries()) {
    if (count > max) {
      max = count;
      winners = [target];
    } else if (count === max) {
      winners.push(target);
    }
  }
  return winners;
}

function applyDeaths(game: GameState, targets: string[]) {
  const unique = Array.from(new Set(targets)).filter((id) => game.aliveIds.includes(id));
  game.aliveIds = game.aliveIds.filter((id) => !unique.includes(id));
  return unique;
}

function checkWin(game: GameState) {
  const aliveRoles = game.aliveIds.map((id) => game.roleAssignments[id]);
  const wolves = aliveRoles.filter((role) => isWerewolfRole(role)).length;
  const others = aliveRoles.length - wolves;
  if (wolves === 0) {
    game.phase = "end";
    game.result = { winners: "villagers", reason: "狼人全部出局" };
    return true;
  }
  if (wolves >= others) {
    game.phase = "end";
    game.result = { winners: "werewolves", reason: "狼人数量达到或超过好人" };
    return true;
  }
  return false;
}

function resolveNight(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>): RoomEvent[] {
  const events: RoomEvent[] = [];
  const wolfTally = countVotes(game.nightActions.wolfVotes);
  const wolfTarget = selectTopTarget(wolfTally);

  const guardTarget = Object.values(game.nightActions.guardProtects).find(Boolean) || null;
  const witchHealDecision = Object.values(game.nightActions.witchHeal).some((v) => v === true);
  const witchPoisonTarget = Object.values(game.nightActions.witchPoison).find(Boolean) || null;

  let victim: string | null = wolfTarget || null;
  if (victim && guardTarget && guardTarget === victim) {
    if (!(witchHealDecision && ruleSet.witch.healAndGuardBreaks)) {
      victim = null;
    }
  }

  if (victim && witchHealDecision) {
    if (!(guardTarget && guardTarget === victim && ruleSet.witch.healAndGuardBreaks)) {
      victim = null;
    }
  }

  const deathDetails: PendingDeathDetail[] = [];
  if (victim) deathDetails.push({ playerId: victim, cause: "wolf_kill" });
  if (witchPoisonTarget) deathDetails.push({ playerId: witchPoisonTarget, cause: "poison" });

  const shouldDeferFirstNightDeaths =
    game.day === 0 &&
    ruleSet.sheriff.enabled;

  if (shouldDeferFirstNightDeaths) {
    game.deferredFirstNightDeaths = normalizeDeathDetails(deathDetails);
    game.deferredFirstNightSourceDay = game.day;
    const deferredIds = (game.deferredFirstNightDeaths || []).map((detail) => detail.playerId);
    if (deferredIds.length === 0) {
      events.push(pushPublicSystemMessage(room, game, "天亮了，昨夜平安无事。"));
      recordStateTimeline(game, room, "night_result", "首夜结果：平安夜。");
    } else {
      const refs = deferredIds.map((id) => getSeatRef(room, id)).join("、");
      events.push(pushPublicSystemMessage(room, game, "天亮了，请先进行警长竞选。"));
      events.push(pushPublicSystemMessage(room, game, "首夜死亡将在警长流程结束后统一公布与结算。"));
      recordStateTimeline(game, room, "night_result_deferred", `首夜死亡待警后结算：${refs}。`);
    }
    events.push(...startDayFlow(game, room, ruleSet));
    return events;
  }

  const resolvedDeaths = applyDeathDetails(game, deathDetails);
  const deadIds = resolvedDeaths.map((detail) => detail.playerId);
  syncRoomPlayers(room, game);

  if (deadIds.length === 0) {
    events.push(pushPublicSystemMessage(room, game, "天亮了，昨夜平安无事。"));
    recordStateTimeline(game, room, "night_result", "昨夜结果：平安夜。");
  } else {
    const refs = deadIds.map((id) => getSeatRef(room, id)).join("、");
    events.push(pushPublicSystemMessage(room, game, `天亮了，昨夜死亡：${refs}。`));
    recordStateTimeline(game, room, "night_result", `昨夜死亡：${refs}。`);
  }

  events.push(...startPostDeathFlow(game, room, ruleSet, resolvedDeaths, "night", "day", game.day));
  return events;
}

function resolveVote(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>): RoomEvent[] {
  const events: RoomEvent[] = [];
  const tally = countVotes(game.voteActions, (voterId) => {
    if (ruleSet.sheriff.sheriffVoteWeight > 1 && game.sheriffId === voterId) {
      return ruleSet.sheriff.sheriffVoteWeight;
    }
    return 1;
  });
  const target = selectTopTarget(tally);

  if (!target) {
    if (ruleSet.sheriff.voteTieBreakBySheriff && game.sheriffId && isAlive(game, game.sheriffId)) {
      game.sheriffJudgeCandidates = selectTopTargets(tally);
      game.phase = "sheriff_judge";
      game.pending = {
        kind: "sheriff_judge",
        required: [game.sheriffId],
        nextPhase: "night",
      };
      events.push(makePhaseEvent("sheriff_judge", game.day));
      events.push(pushPublicSystemMessage(room, game, "投票平票，警长进行裁决。"));
      return events;
    }
    events.push(pushPublicSystemMessage(room, game, "投票出现平票，无人出局。"));
    const voteLines = Object.entries(game.voteActions)
      .filter(([, targetId]) => Boolean(targetId))
      .map(([voterId, targetId]) => `${getSeatRef(room, voterId)}->${getSeatRef(room, targetId as string)}`);
    if (voteLines.length > 0) {
      events.push(pushPublicSystemMessage(room, game, `放逐投票票型：${voteLines.join("，")}。`));
    }
    if (voteLines.length > 0) {
      recordStateTimeline(game, room, "day_vote", `放逐投票：${voteLines.join("，")}。`);
    }
    recordStateTimeline(game, room, "day_vote_result", "放逐投票平票，无人出局。");
    events.push(...startNight(game, room, ruleSet));
    return events;
  }

  const voteLines = Object.entries(game.voteActions)
    .filter(([, targetId]) => Boolean(targetId))
    .map(([voterId, targetId]) => `${getSeatRef(room, voterId)}->${getSeatRef(room, targetId as string)}`);
  if (voteLines.length > 0) {
    events.push(pushPublicSystemMessage(room, game, `放逐投票票型：${voteLines.join("，")}。`));
  }
  if (voteLines.length > 0) {
    recordStateTimeline(game, room, "day_vote", `放逐投票：${voteLines.join("，")}。`);
  }
  const dead = applyDeathDetails(game, [{ playerId: target, cause: "vote" }]);
  syncRoomPlayers(room, game);
  const seatRef = getSeatRef(room, target);
  events.push(pushPublicSystemMessage(room, game, `投票结果：${seatRef} 出局。`));
  recordStateTimeline(game, room, "day_vote_result", `放逐出局：${getSeatRef(room, target)}。`);

  events.push(...startPostDeathFlow(game, room, ruleSet, dead, "vote", "night"));
  return events;
}

function resolveSheriffSignup(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>) {
  const events: RoomEvent[] = [];
  const candidates = [...game.sheriffCandidates];
  const candidateRefs = candidates.map((id) => getSeatRef(room, id)).join("、");
  if (candidateRefs) {
    recordStateTimeline(game, room, "sheriff_candidates", `上警名单：${candidateRefs}。`);
  } else {
    recordStateTimeline(game, room, "sheriff_candidates", "上警名单为空。");
  }
  if (candidates.length === 0) {
    events.push(pushPublicSystemMessage(room, game, "无人上警，本局无警长。"));
    events.push(...startDayAfterSheriff(game, room, ruleSet));
    return events;
  }
  if (candidates.length === 1) {
    game.sheriffId = candidates[0];
    events.push(pushPublicSystemMessage(room, game, `警长当选：${getSeatRef(room, candidates[0])}`));
    recordStateTimeline(game, room, "sheriff_result", `警长当选：${getSeatRef(room, candidates[0])}。`);
    events.push(...startDayAfterSheriff(game, room, ruleSet));
    return events;
  }
  events.push(...startSheriffSpeech(game, room));
  return events;
}

function resolveSheriffSpeech(game: GameState, room: Room) {
  const candidates = [...game.sheriffCandidates].filter((id) => isAlive(game, id));
  if (candidates.length === 0) {
    return [
      pushPublicSystemMessage(room, game, "所有候选人已退水，本局无警长。"),
      ...startDayAfterSheriff(game, room, getRuleSet(game.boardId)),
    ];
  }
  if (candidates.length === 1) {
    game.sheriffId = candidates[0];
    return [
      pushPublicSystemMessage(room, game, `警长当选：${getSeatRef(room, candidates[0])}`),
      ...startDayAfterSheriff(game, room, getRuleSet(game.boardId)),
    ];
  }
  return startSheriffVote(game, room, 1);
}

function resolveSheriffVote(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>) {
  const events: RoomEvent[] = [];
  const tally = countVotes(game.sheriffVotes);
  const voteLines = Object.entries(game.sheriffVotes)
    .filter(([, target]) => Boolean(target))
    .map(([voterId, targetId]) => `${getSeatRef(room, voterId)}->${getSeatRef(room, targetId as string)}`);
  if (voteLines.length > 0) {
    events.push(pushPublicSystemMessage(room, game, `警长投票票型：${voteLines.join("，")}。`));
  }
  if (voteLines.length > 0) {
    recordStateTimeline(game, room, "sheriff_vote", `警长投票：${voteLines.join("，")}。`);
  }
  const target = selectTopTarget(tally);
  if (!target) {
    if (ruleSet.sheriff.pkEnabled && game.sheriffRound === 1) {
      const tieList = selectTopTargets(tally);
      game.sheriffRound = 2;
      game.sheriffCandidates = tieList;
      game.sheriffJudgeCandidates = tieList;
      events.push(pushPublicSystemMessage(room, game, "警长投票平票，进入 PK。"));
      events.push(...startSheriffPk(game, room));
      return events;
    }
    events.push(pushPublicSystemMessage(room, game, "警长投票再次平票，本局无警长。"));
    recordStateTimeline(game, room, "sheriff_result", "警长投票平票，本局无警长。");
    events.push(...startDayAfterSheriff(game, room, ruleSet));
    return events;
  }
  game.sheriffId = target;
  events.push(pushPublicSystemMessage(room, game, `警长当选：${getSeatRef(room, target)}`));
  recordStateTimeline(game, room, "sheriff_result", `警长当选：${getSeatRef(room, target)}。`);
  events.push(...startDayAfterSheriff(game, room, ruleSet));
  return events;
}

function resolveSheriffJudge(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>, target: string) {
  const events: RoomEvent[] = [];
  const dead = applyDeathDetails(game, [{ playerId: target, cause: "vote" }]);
  syncRoomPlayers(room, game);
  events.push(pushPublicSystemMessage(room, game, `警长裁决：${getSeatRef(room, target)} 出局。`));
  recordStateTimeline(game, room, "sheriff_judge", `警长裁决出局：${getSeatRef(room, target)}。`);
  events.push(...startPostDeathFlow(game, room, ruleSet, dead, "vote", "night"));
  return events;
}

function resolveHunter(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>) {
  if (game.pendingDeathSteps) game.pendingDeathSteps.hunterDone = true;
  return advancePostDeath(game, room, ruleSet);
}

function resolveSheriffTransfer(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>) {
  if (game.pendingDeathSteps) game.pendingDeathSteps.sheriffTransferDone = true;
  return advancePostDeath(game, room, ruleSet);
}

function resolveLastWords(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>) {
  if (game.pendingDeathSteps) game.pendingDeathSteps.lastWordsDone = true;
  return advancePostDeath(game, room, ruleSet);
}

function startNight(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>): RoomEvent[] {
  clearNightActions(game);
  game.phase = "night";
  game.pending = { kind: "night", required: [], nightIndex: -1 };
  game.nightWolfSpoken = {};
  game.wolfChatOrderDay = game.day;
  game.wolfChatOrder = [];
  game.wolfChatCursor = 0;
  game.wolfChatOpenDay = undefined;
  game.wolfChatDeadline = undefined;
  game.wolfChatClosedDay = undefined;
  const events: RoomEvent[] = [
    makePhaseEvent("night", game.day),
    pushPublicSystemMessage(room, game, "天黑请闭眼。"),
  ];
  events.push(...setNightStep(game, room, ruleSet, 0));
  return events;
}

function startDayFlow(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>): RoomEvent[] {
  game.day += 1;
  recordStateTimeline(game, room, "day_advance", `进入第${game.day}天。`);
  if (game.sheriffElectionResume && supportsSheriffDoubleExplosion(game)) {
    return resumeSheriffElection(game, room, ruleSet);
  }
  if (
    ruleSet.sheriff.enabled &&
    (!ruleSet.sheriff.firstDayOnly || game.day === 1) &&
    !game.sheriffId &&
    !(supportsSheriffDoubleExplosion(game) && (game.sheriffExplosionCount || 0) >= 2)
  ) {
    return startSheriffSignup(game, room);
  }
  if (hasDeferredFirstNightDeaths(game)) {
    return resolveDeferredFirstNightDeaths(game, room, ruleSet);
  }
  return startDay(game, room, ruleSet);
}

function startDay(game: GameState, room: Room, _ruleSet: ReturnType<typeof getRuleSet>): RoomEvent[] {
  game.phase = "day";
  const ordered = orderBySeat(room, alivePlayers(room, game).map((p) => p.id));
  game.pending = {
    kind: "day",
    required: ordered,
  };
  return [
    makePhaseEvent("day", game.day),
    pushPublicSystemMessage(room, game, "天亮请睁眼，开始白天发言。"),
  ];
}

function startVote(game: GameState, room: Room): RoomEvent[] {
  game.phase = "vote";
  game.voteActions = {};
  game.pending = {
    kind: "vote",
    required: alivePlayers(room, game).map((p) => p.id),
  };
  return [makePhaseEvent("vote", game.day), pushPublicSystemMessage(room, game, "请开始放逐投票。")];
}

function startSheriffSignup(game: GameState, room: Room): RoomEvent[] {
  game.phase = "sheriff_signup";
  game.sheriffCandidates = [];
  game.sheriffVotes = {};
  game.sheriffRound = 1;
  game.sheriffJudgeCandidates = [];
  game.pending = {
    kind: "sheriff_signup",
    required: alivePlayers(room, game).map((p) => p.id),
  };
  return [
    makePhaseEvent("sheriff_signup", game.day),
    pushPublicSystemMessage(room, game, "警长竞选开始，请选择上警或不上警。"),
  ];
}

function startSheriffSpeech(game: GameState, room: Room): RoomEvent[] {
  game.phase = "sheriff_speech";
  const { ordered, startId } = orderBySeatWithRandomStart(room, [...game.sheriffCandidates]);
  game.pending = {
    kind: "sheriff_speech",
    required: ordered,
  };
  const orderText = ordered.map((id) => getSeatRef(room, id)).join("->");
  return [
    makePhaseEvent("sheriff_speech", game.day),
    pushPublicSystemMessage(room, game, "上警玩家请依次发言。"),
    startId ? pushPublicSystemMessage(room, game, `警上发言起点：${getSeatRef(room, startId)}。`) : undefined,
    pushPublicSystemMessage(room, game, `警上发言顺序：${orderText || "无"}`),
  ].filter(Boolean) as RoomEvent[];
}

function startSheriffPk(game: GameState, room: Room): RoomEvent[] {
  game.phase = "sheriff_pk";
  const { ordered, startId } = orderBySeatWithRandomStart(room, [...game.sheriffCandidates]);
  game.pending = {
    kind: "sheriff_pk",
    required: ordered,
  };
  const orderText = ordered.map((id) => getSeatRef(room, id)).join("->");
  return [
    makePhaseEvent("sheriff_pk", game.day),
    pushPublicSystemMessage(room, game, "PK玩家请依次发言。"),
    startId ? pushPublicSystemMessage(room, game, `PK发言起点：${getSeatRef(room, startId)}。`) : undefined,
    pushPublicSystemMessage(room, game, `PK发言顺序：${orderText || "无"}`),
  ].filter(Boolean) as RoomEvent[];
}

function startSheriffVote(game: GameState, room: Room, round: 1 | 2): RoomEvent[] {
  game.phase = "sheriff_vote";
  game.sheriffRound = round;
  game.sheriffVotes = {};
  const eligibleVoters = alivePlayers(room, game)
    .map((p) => p.id)
    .filter((id) => !game.sheriffCandidates.includes(id));
  game.pending = {
    kind: "sheriff_vote",
    required: eligibleVoters,
  };
  if (eligibleVoters.length === 0) {
    recordStateTimeline(game, room, "sheriff_vote", "警长投票无人具备投票资格。");
    return [
      makePhaseEvent("sheriff_vote", game.day),
      pushPublicSystemMessage(room, game, "无人具备警长投票资格，本局无警长。"),
      ...startDayAfterSheriff(game, room, getRuleSet(game.boardId)),
    ];
  }
  return [
    makePhaseEvent("sheriff_vote", game.day),
    pushPublicSystemMessage(room, game, "请投票选出警长。"),
  ];
}

function resumeSheriffElection(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>): RoomEvent[] {
  const resume = game.sheriffElectionResume;
  if (!resume) {
    return startDay(game, room, ruleSet);
  }

  const candidates = resume.candidates.filter((playerId) => isAlive(game, playerId));
  game.sheriffCandidates = candidates;
  game.sheriffVotes = {};
  game.sheriffRound = resume.round;
  game.sheriffJudgeCandidates = [...candidates];
  game.sheriffElectionResume = undefined;

  if (resume.phase !== "sheriff_signup") {
    if (candidates.length === 0) {
      return [
        pushPublicSystemMessage(room, game, "竞选恢复后无有效候选人，本局无警长。"),
        ...startDayAfterSheriff(game, room, ruleSet),
      ];
    }
    if (candidates.length === 1) {
      game.sheriffId = candidates[0];
      return [
        pushPublicSystemMessage(
          room,
          game,
          `竞选恢复后仅剩一名候选人，警长当选：${getSeatRef(room, candidates[0])}`
        ),
        ...startDayAfterSheriff(game, room, ruleSet),
      ];
    }
  }

  if (resume.phase === "sheriff_signup") {
    game.phase = "sheriff_signup";
    game.pending = {
      kind: "sheriff_signup",
      required: alivePlayers(room, game).map((p) => p.id),
    };
    return [
      makePhaseEvent("sheriff_signup", game.day),
      pushPublicSystemMessage(room, game, "警长竞选恢复：继续上警报名。"),
    ];
  }

  if (resume.phase === "sheriff_speech") {
    return [
      pushPublicSystemMessage(room, game, "警长竞选恢复：继续警上发言。"),
      ...startSheriffSpeech(game, room),
    ];
  }

  if (resume.phase === "sheriff_pk") {
    return [
      pushPublicSystemMessage(room, game, "警长竞选恢复：继续 PK 发言。"),
      ...startSheriffPk(game, room),
    ];
  }

  return [
    pushPublicSystemMessage(room, game, "警长竞选恢复：继续警长投票。"),
    ...startSheriffVote(game, room, resume.round),
  ];
}

function getNightActors(room: Room, game: GameState, step: NightStepId, ruleSet: ReturnType<typeof getRuleSet>) {
  if (step === "wolf_kill") {
    const players = alivePlayers(room, game).filter((p) => getBaseRoleId(game, p.id) === "werewolf");
    const wolves = players.filter((player) => canJoinWolfKill(game, player.id));
    const hasTarget = alivePlayers(room, game).some((p) => !isWerewolfRole(getRole(game, p.id)));
    return hasTarget ? wolves : [];
  }
  if (step === "seer_check") {
    const players = alivePlayers(room, game).filter((p) => getBaseRoleId(game, p.id) === "seer");
    const aliveCount = alivePlayers(room, game).length;
    return aliveCount > 1 ? players : [];
  }
  if (step === "guard") {
    const players = alivePlayers(room, game).filter((p) => getBaseRoleId(game, p.id) === "guard");
    return players.filter((player) => {
      let targets = alivePlayers(room, game);
      if (!ruleSet.guard.allowSelf) {
        targets = targets.filter((p) => p.id !== player.id);
      }
      const last = game.guardLastTarget[player.id];
      if (!ruleSet.guard.allowConsecutive && last) {
        targets = targets.filter((p) => p.id !== last);
      }
      return targets.length > 0;
    });
  }
  if (step === "witch") {
    const players = alivePlayers(room, game).filter((p) => getBaseRoleId(game, p.id) === "witch");
    return players.filter((p) => {
      const state = game.abilityState.witch[p.id];
      return state && (!state.healUsed || !state.poisonUsed);
    });
  }
  return [];
}

function setNightStep(
  game: GameState,
  room: Room,
  ruleSet: ReturnType<typeof getRuleSet>,
  startIndex: number
): RoomEvent[] {
  const order = ruleSet.nightOrder;
  for (let i = startIndex; i < order.length; i += 1) {
    const step = order[i];
    const actors = getNightActors(room, game, step, ruleSet);
    if (actors.length === 0) continue;
    const events: RoomEvent[] = [];
    game.pending = {
      kind: "night",
      required: actors.map((p) => p.id),
      nightRole: step,
      nightIndex: i,
    };
    const narration = getNightStepNarration(step);
    if (narration) {
      events.push(pushPublicSystemMessage(room, game, narration));
    }

    if (step === "witch") {
      const wolfTarget = selectTopTarget(countVotes(game.nightActions.wolfVotes));
      for (const actor of actors) {
        const state = game.abilityState.witch[actor.id];
        if (!state) continue;
        if (state.healUsed && !ruleSet.witch.revealWolfTargetWithoutHeal) {
          continue;
        }
        ensureNotes(game, actor.id);
        if (wolfTarget) {
        game.notes[actor.id].push(`今晚狼刀目标是：${getSeatRef(room, wolfTarget)}。`);
        } else {
          game.notes[actor.id].push("今晚狼人未能达成一致。");
        }
      }
    }

    return events;
  }

  game.pending = { kind: null, required: [] };
  return resolveNight(game, room, ruleSet);
}

function shouldLastWords(
  game: GameState,
  ruleSet: ReturnType<typeof getRuleSet>,
  deaths: string[],
  cause: PostDeathCause | undefined,
  sourceDay: number
) {
  if (deaths.length === 0) return false;
  if (cause === "vote") return ruleSet.lastWords.voteOut;
  if (cause === "night") {
    if (ruleSet.lastWords.firstNightOnly) {
      return sourceDay === 0;
    }
    return true;
  }
  return false;
}

function startPostDeathFlow(
  game: GameState,
  room: Room,
  ruleSet: ReturnType<typeof getRuleSet>,
  deaths: PendingDeathDetail[],
  cause: PostDeathCause,
  nextPhase: PhaseId,
  sourceDay = game.day,
  dayStartMode: "flow" | "direct" = "flow"
): RoomEvent[] {
  const normalized = normalizeDeathDetails(deaths);
  game.pendingDeathDetails = normalized;
  game.pendingDeaths = normalized.map((detail) => detail.playerId);
  game.pendingDeathCause = cause;
  game.pendingLastWordsIds = shouldLastWords(game, ruleSet, game.pendingDeaths, cause, sourceDay)
    ? [...game.pendingDeaths]
    : [];
  game.pendingDeathSteps = {
    hunterDone: false,
    sheriffTransferDone: false,
    lastWordsDone: false,
  };
  game.pending = {
    kind: null,
    required: [],
    nextPhase,
    dayStartMode: nextPhase === "day" ? dayStartMode : undefined,
  };
  return advancePostDeath(game, room, ruleSet);
}

function hasDeferredFirstNightDeaths(game: GameState) {
  return Boolean(game.deferredFirstNightDeaths && game.deferredFirstNightDeaths.length > 0);
}

function resolveDeferredFirstNightDeaths(
  game: GameState,
  room: Room,
  ruleSet: ReturnType<typeof getRuleSet>
): RoomEvent[] {
  const deferred = normalizeDeathDetails(game.deferredFirstNightDeaths || []);
  const sourceDay = game.deferredFirstNightSourceDay ?? 0;
  game.deferredFirstNightDeaths = [];
  game.deferredFirstNightSourceDay = undefined;

  if (deferred.length === 0) {
    return startDay(game, room, ruleSet);
  }

  const resolved = applyDeathDetails(game, deferred);
  syncRoomPlayers(room, game);
  const deadIds = resolved.map((detail) => detail.playerId);
  const events: RoomEvent[] = [];

  if (deadIds.length === 0) {
    events.push(pushPublicSystemMessage(room, game, "警长流程结束，首夜死亡结算为空。"));
    recordStateTimeline(game, room, "first_night_settlement", "警后结算首夜：无人死亡。");
    events.push(...startDay(game, room, ruleSet));
    return events;
  }

  const names = deadIds.map((id) => getSeatRef(room, id)).join("、");
  const refs = deadIds.map((id) => getSeatRef(room, id)).join("、");
    events.push(pushPublicSystemMessage(room, game, `警长流程结束，公布首夜死亡：${names}。`));
  recordStateTimeline(game, room, "first_night_settlement", `警后结算首夜死亡：${refs}。`);
  events.push(
    ...startPostDeathFlow(
      game,
      room,
      ruleSet,
      resolved,
      "night",
      "day",
      sourceDay,
      "direct"
    )
  );
  return events;
}

function startDayAfterSheriff(
  game: GameState,
  room: Room,
  ruleSet: ReturnType<typeof getRuleSet>
): RoomEvent[] {
  if (hasDeferredFirstNightDeaths(game)) {
    return resolveDeferredFirstNightDeaths(game, room, ruleSet);
  }
  return startDay(game, room, ruleSet);
}

function advancePostDeath(game: GameState, room: Room, ruleSet: ReturnType<typeof getRuleSet>): RoomEvent[] {
  const events: RoomEvent[] = [];
  const deaths = game.pendingDeaths || [];
  const cause = game.pendingDeathCause;
  const causeMap = causeMapFromDetails(game.pendingDeathDetails);
  const fallbackCause = fallbackHunterCause(cause);
  const lastWordsIds = game.pendingLastWordsIds || [];
  const steps = game.pendingDeathSteps;
  const nextPhase = game.pending.nextPhase || "night";
  const dayStartMode = game.pending.dayStartMode || "flow";

  if (!ruleSet.sheriff.transferOnDeath && game.sheriffId && !isAlive(game, game.sheriffId)) {
    game.sheriffId = undefined;
  }

  if (!steps) {
    if (checkWin(game)) {
      events.push(pushPublicSystemMessage(room, game, `游戏结束：${game.result?.reason}`));
      return events;
    }
    if (nextPhase === "day") {
      events.push(
        ...(dayStartMode === "direct"
          ? startDay(game, room, ruleSet)
          : startDayFlow(game, room, ruleSet))
      );
      return events;
    }
    if (nextPhase === "night") {
      events.push(...startNight(game, room, ruleSet));
      return events;
    }
    if (nextPhase === "vote") {
      events.push(...startVote(game, room));
      return events;
    }
    return events;
  }

  if (!steps.hunterDone) {
    const hunterIds = deaths.filter((id) => {
      const baseRole = getBaseRoleId(game, id);
      const state = game.abilityState.hunter[id];
      const deathCause = causeMap.get(id) || fallbackCause;
      return baseRole === "hunter" && state?.canShoot && shouldHunterTriggerByCause(deathCause);
    });
    if (hunterIds.length > 0) {
      game.phase = "hunter";
      game.pending = { kind: "hunter", required: hunterIds, nextPhase };
      events.push(makePhaseEvent("hunter", game.day));
      events.push(pushPublicSystemMessage(room, game, "猎人可以选择带走一名玩家。"));
      return events;
    }
    steps.hunterDone = true;
  }

  if (!steps.sheriffTransferDone) {
    if (ruleSet.sheriff.transferOnDeath && game.sheriffId && !isAlive(game, game.sheriffId)) {
      game.phase = "sheriff_transfer";
      game.pending = { kind: "sheriff_transfer", required: [game.sheriffId], nextPhase };
      events.push(makePhaseEvent("sheriff_transfer", game.day));
      events.push(pushPublicSystemMessage(room, game, "警长可以选择移交或撕毁警徽。"));
      return events;
    }
    steps.sheriffTransferDone = true;
  }

  if (!steps.lastWordsDone) {
    if (lastWordsIds.length > 0) {
      game.phase = "last_words";
      game.pending = { kind: "last_words", required: lastWordsIds, nextPhase };
      events.push(makePhaseEvent("last_words", game.day));
      events.push(pushPublicSystemMessage(room, game, "请发表遗言。"));
      return events;
    }
    steps.lastWordsDone = true;
  }

  game.pendingDeaths = [];
  game.pendingDeathCause = undefined;
  game.pendingDeathDetails = [];
  game.pendingLastWordsIds = [];
  game.pendingDeathSteps = undefined;

  if (checkWin(game)) {
    events.push(pushPublicSystemMessage(room, game, `游戏结束：${game.result?.reason}`));
    return events;
  }

  if (nextPhase === "day") {
    events.push(
      ...(dayStartMode === "direct"
        ? startDay(game, room, ruleSet)
        : startDayFlow(game, room, ruleSet))
    );
  } else if (nextPhase === "night") {
    events.push(...startNight(game, room, ruleSet));
  } else if (nextPhase === "vote") {
    events.push(...startVote(game, room));
  }
  return events;
}

function removePending(game: GameState, playerId: string) {
  game.pending.required = game.pending.required.filter((id) => id !== playerId);
}

function hasPending(game: GameState, playerId: string) {
  return game.pending.required.includes(playerId);
}

function nightActionCompleted(
  game: GameState,
  playerId: string,
  baseRole: BaseRoleId,
  ruleSet: ReturnType<typeof getRuleSet>
) {
  if (baseRole === "werewolf") {
    return hasOwn(game.nightActions.wolfVotes, playerId);
  }
  if (baseRole === "seer") {
    return hasOwn(game.nightActions.seerChecks, playerId);
  }
  if (baseRole === "guard") {
    return hasOwn(game.nightActions.guardProtects, playerId);
  }
  if (baseRole === "witch") {
    const state = game.abilityState.witch[playerId];
    if (!state) return true;
    const healReady = state.healUsed || hasOwn(game.nightActions.witchHeal, playerId);
    const poisonReady = state.poisonUsed || hasOwn(game.nightActions.witchPoison, playerId);
    if (!ruleSet.witch.poisonOptional && !state.poisonUsed) {
      return healReady && poisonReady;
    }
    return healReady && poisonReady;
  }
  return true;
}

export function applyAction(params: {
  room: Room;
  game: GameState;
  player: Player;
  action: ActionInput;
}): { ok: true; events: RoomEvent[] } | { ok: false; error: string } {
  const { room, game, player, action } = params;
  const now = Date.now();
  const ruleSet = getRuleSet(game.boardId);
  const roleId = getRole(game, player.id);
  const baseRole = getBaseRole(roleId);

  if (game.phase === "end") {
    return { ok: false, error: "游戏已结束。" };
  }

  const actionNeedsAlive = !["hunter_shoot", "sheriff_transfer", "last_words"].includes(action.type);
  if (actionNeedsAlive && !isAlive(game, player.id)) {
    return { ok: false, error: "你已经出局，无法操作。" };
  }

  const events: RoomEvent[] = [];

  if (action.type === "chat") {
    if (!action.payload?.text || typeof action.payload.text !== "string") {
      return { ok: false, error: "发言内容不能为空。" };
    }
    if (!["day", "sheriff_speech", "sheriff_pk"].includes(game.phase)) {
      return { ok: false, error: "当前阶段无法发言。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "当前不是你的发言轮次。" };
    }
    const message: ChatMessage = {
      id: newId("chat"),
      ts: now,
      roomId: room.id,
      playerId: player.id,
      playerName: player.name,
      speakerType: player.type,
      channel: "public",
      text: action.payload.text.trim().slice(0, 300),
    };
    game.transcript.push(message);
    if (game.phase === "day") {
      game.daySpoken[player.id] = game.day;
    }
    events.push(makeChatEvent(message));
    removePending(game, player.id);
    if (game.pending.required.length === 0) {
      if (game.pending.kind === "day") {
        events.push(...startVote(game, room));
      } else if (game.pending.kind === "sheriff_speech") {
        events.push(...resolveSheriffSpeech(game, room));
      } else if (game.pending.kind === "sheriff_pk") {
        events.push(...startSheriffVote(game, room, 2));
      }
    }
    return { ok: true, events };
  }

  if (action.type === "wolf_chat") {
    if (game.phase !== "night") {
      return { ok: false, error: "当前阶段无法私聊。" };
    }
    if (!canSeeWolfChat(game, player.id)) {
      return { ok: false, error: "你的身份当前无法进入狼队频道。" };
    }
    if (player.type === "ai" && game.nightWolfSpoken[player.id] === game.day) {
      return { ok: false, error: "今晚已发言。" };
    }
    if (!action.payload?.text || typeof action.payload.text !== "string") {
      return { ok: false, error: "私聊内容不能为空。" };
    }
    const message: ChatMessage = {
      id: newId("chat"),
      ts: now,
      roomId: room.id,
      playerId: player.id,
      playerName: player.name,
      speakerType: player.type,
      channel: "wolf",
      text: action.payload.text.trim().slice(0, 300),
    };
    game.transcript.push(message);
    game.wolfChatIds.push(message.id);
    game.nightWolfSpoken[player.id] = game.day;
    events.push(makeChatEvent(message));
    return { ok: true, events };
  }

  if (action.type === "last_words") {
    if (game.pending.kind !== "last_words") {
      return { ok: false, error: "当前阶段无法遗言。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已经完成遗言。" };
    }
    if (!action.payload?.text || typeof action.payload.text !== "string") {
      return { ok: false, error: "遗言内容不能为空。" };
    }
    const message: ChatMessage = {
      id: newId("chat"),
      ts: now,
      roomId: room.id,
      playerId: player.id,
      playerName: player.name,
      speakerType: player.type,
      channel: "public",
      text: `【遗言】${action.payload.text.trim().slice(0, 300)}`,
    };
    game.transcript.push(message);
    events.push(makeChatEvent(message));
    removePending(game, player.id);
    if (game.pending.required.length === 0) {
      events.push(...resolveLastWords(game, room, ruleSet));
    }
    return { ok: true, events };
  }

  if (action.type === "self_destruct") {
    if (!ruleSet.selfDestruct.enabled) {
      return { ok: false, error: "当前规则不允许自爆。" };
    }
    const inSheriffElection = isSheriffElectionPhase(game.phase);
    const canExplodeInCurrentPhase =
      game.phase === "day" || (inSheriffElection && supportsSheriffDoubleExplosion(game));
    if (!canExplodeInCurrentPhase) {
      return { ok: false, error: "当前阶段无法自爆。" };
    }
    if (baseRole !== "werewolf") {
      return { ok: false, error: "只有狼人可以自爆。" };
    }
    const targetId = getTargetIdFromPayload(room, action.payload);
    if (targetId && !isWolfKing(roleId)) {
      return { ok: false, error: "只有白狼王可以自爆带人。" };
    }
    const deathDetails: PendingDeathDetail[] = [{ playerId: player.id, cause: "self_destruct" }];
    let carriedTargetName = "";
    if (targetId) {
      if (targetId === player.id || !isAlive(game, targetId)) {
        return { ok: false, error: "带人目标无效。" };
      }
      deathDetails.push({ playerId: targetId, cause: "wolf_king_take" });
      carriedTargetName = getSeatRef(room, targetId);
    }

    const beforeExplosionCount = game.sheriffExplosionCount || 0;
    if (inSheriffElection && supportsSheriffDoubleExplosion(game)) {
      if (beforeExplosionCount === 0) {
        game.sheriffExplosionCount = 1;
        game.sheriffElectionResume = {
          phase: game.phase as "sheriff_signup" | "sheriff_speech" | "sheriff_vote" | "sheriff_pk",
          candidates: [...game.sheriffCandidates],
          round: game.sheriffRound,
        };
      } else {
        game.sheriffExplosionCount = 2;
        clearSheriffElectionState(game);
      }
    }

    const dead = applyDeathDetails(game, deathDetails);
    syncRoomPlayers(room, game);
    const nextPhase = inSheriffElection
      ? "night"
      : ruleSet.selfDestruct.endDayImmediately
      ? "night"
      : "vote";
    if (carriedTargetName) {
      events.push(
        pushPublicSystemMessage(
          room,
          game,
          `${getSeatRef(room, player.id)} 自爆并带走了 ${carriedTargetName}。`
        )
      );
      events.push(
        pushPublicSystemMessage(room, game, "被白狼王带走的目标不触发技能且不可发表遗言。")
      );
      recordStateTimeline(
        game,
        room,
        "self_destruct",
        `${getSeatRef(room, player.id)}自爆并带走${getSeatRef(room, targetId as string)}。`
      );
    } else {
      events.push(pushPublicSystemMessage(room, game, `${getSeatRef(room, player.id)} 自爆出局。`));
      recordStateTimeline(game, room, "self_destruct", `${getSeatRef(room, player.id)}自爆出局。`);
    }
    if (inSheriffElection && supportsSheriffDoubleExplosion(game)) {
      if (beforeExplosionCount === 0) {
        events.push(pushPublicSystemMessage(room, game, "首次自爆：警长竞选状态已保留，次日继续。"));
      } else {
        events.push(pushPublicSystemMessage(room, game, "第二次自爆：本局吞警徽，后续无警长。"));
      }
    }
    events.push(...startPostDeathFlow(game, room, ruleSet, dead, "self_destruct", nextPhase));
    return { ok: true, events };
  }

  let handled = false;

  if (action.type === "ready") {
    if (!["day", "sheriff_speech", "sheriff_pk"].includes(game.phase)) {
      return { ok: false, error: "当前阶段无法结束发言。" };
    }
    if (game.pending.kind !== game.phase) {
      return { ok: false, error: "当前阶段无法结束发言。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已确认结束发言。" };
    }
    removePending(game, player.id);
    handled = true;
  } else if (action.type === "sheriff_signup") {
    if (game.phase !== "sheriff_signup" || game.pending.kind !== "sheriff_signup") {
      return { ok: false, error: "当前阶段无法上警。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已完成上警选择。" };
    }
    const join = getBooleanPayload(action.payload, "join");
    if (join && !game.sheriffCandidates.includes(player.id)) {
      game.sheriffCandidates.push(player.id);
    }
    events.push(
      pushPublicSystemMessage(
        room,
        game,
        `${getSeatRef(room, player.id)}${join ? " 上警" : " 不上警"}。`
      )
    );
    recordStateTimeline(
      game,
      room,
      "sheriff_signup_choice",
      `${getSeatRef(room, player.id)}${join ? "选择上警" : "选择不上警"}。`
    );
    removePending(game, player.id);
    handled = true;
  } else if (action.type === "sheriff_withdraw") {
    if (game.phase !== "sheriff_speech" || game.pending.kind !== "sheriff_speech") {
      return { ok: false, error: "当前阶段无法退水。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "当前不是你的发言轮次。" };
    }
    if (!game.sheriffCandidates.includes(player.id)) {
      return { ok: false, error: "你不在警长候选名单中。" };
    }
    game.sheriffCandidates = game.sheriffCandidates.filter((id) => id !== player.id);
    game.sheriffJudgeCandidates = game.sheriffJudgeCandidates.filter((id) => id !== player.id);
    events.push(pushPublicSystemMessage(room, game, `${getSeatRef(room, player.id)} 退水。`));
    recordStateTimeline(game, room, "sheriff_withdraw", `${getSeatRef(room, player.id)}退水。`);
    removePending(game, player.id);
    handled = true;
  } else if (action.type === "sheriff_vote") {
    if (game.phase !== "sheriff_vote" || game.pending.kind !== "sheriff_vote") {
      return { ok: false, error: "当前阶段无法投票。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已投票。" };
    }
    if (game.sheriffCandidates.includes(player.id)) {
      return { ok: false, error: "上警玩家不能参与警长投票。" };
    }
    const target = getTargetIdFromPayload(room, action.payload);
    if (!target || !game.sheriffCandidates.includes(target)) {
      return { ok: false, error: "投票目标无效。" };
    }
    game.sheriffVotes[player.id] = target;
    // Do not broadcast or log per-vote choices during the ongoing sheriff vote.
    removePending(game, player.id);
    handled = true;
  } else if (action.type === "sheriff_judge") {
    if (game.phase !== "sheriff_judge" || game.pending.kind !== "sheriff_judge") {
      return { ok: false, error: "当前阶段无法裁决。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已完成裁决。" };
    }
    if (player.id !== game.sheriffId) {
      return { ok: false, error: "只有警长可以裁决。" };
    }
    const target = getTargetIdFromPayload(room, action.payload);
    if (!target || !game.sheriffJudgeCandidates.includes(target)) {
      return { ok: false, error: "裁决目标无效。" };
    }
    removePending(game, player.id);
    handled = true;
    events.push(...resolveSheriffJudge(game, room, ruleSet, target));
    return { ok: true, events };
  } else if (action.type === "sheriff_transfer") {
    if (game.phase !== "sheriff_transfer" || game.pending.kind !== "sheriff_transfer") {
      return { ok: false, error: "当前阶段无法移交警徽。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已完成警徽处理。" };
    }
    if (player.id !== game.sheriffId) {
      return { ok: false, error: "只有警长可以移交警徽。" };
    }
    const destroy = getBooleanPayload(action.payload, "destroy");
    const target = getTargetIdFromPayload(room, action.payload);
    if (!destroy) {
      if (!target || !isAlive(game, target)) {
        return { ok: false, error: "移交目标无效。" };
      }
      game.sheriffId = target;
      events.push(pushPublicSystemMessage(room, game, `警徽移交给 ${getSeatRef(room, target)}。`));
      recordStateTimeline(
        game,
        room,
        "sheriff_transfer",
        `警徽移交：${getSeatRef(room, player.id)} -> ${getSeatRef(room, target)}。`
      );
    } else {
      game.sheriffId = undefined;
      events.push(pushPublicSystemMessage(room, game, "警徽已撕毁，本局无警长。"));
      recordStateTimeline(game, room, "sheriff_transfer", `${getSeatRef(room, player.id)}撕毁警徽。`);
    }
    removePending(game, player.id);
    handled = true;
  } else if (action.type === "vote") {
    if (game.phase !== "vote" || game.pending.kind !== "vote") {
      return { ok: false, error: "当前阶段无法投票。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已投票。" };
    }
    const target = getTargetIdFromPayload(room, action.payload);
    if (!target || !isAlive(game, target)) {
      return { ok: false, error: "投票目标无效。" };
    }
    game.voteActions[player.id] = target;
    // Do not broadcast or log per-vote choices during the ongoing day vote.
    removePending(game, player.id);
    handled = true;
  } else if (action.type === "wolf_kill") {
    if (game.phase !== "night" || game.pending.kind !== "night") {
      return { ok: false, error: "当前阶段无法行动。" };
    }
    if (game.pending.nightRole !== "wolf_kill") {
      return { ok: false, error: "当前不是狼人行动时间。" };
    }
    if (!canJoinWolfKill(game, player.id)) {
      return { ok: false, error: "你的身份当前不能参与狼刀。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已完成夜晚行动。" };
    }
    const target = getTargetIdFromPayload(room, action.payload);
    if (!target || !isAlive(game, target)) {
      return { ok: false, error: "目标无效。" };
    }
    if (isWerewolfRole(getRole(game, target))) {
      return { ok: false, error: "不能选择狼人作为目标。" };
    }
    game.nightActions.wolfVotes[player.id] = target;
    if (nightActionCompleted(game, player.id, baseRole, ruleSet)) {
      removePending(game, player.id);
    }
    handled = true;
  } else if (action.type === "seer_check") {
    if (game.phase !== "night" || game.pending.kind !== "night") {
      return { ok: false, error: "当前阶段无法行动。" };
    }
    if (game.pending.nightRole !== "seer_check") {
      return { ok: false, error: "当前不是预言家行动时间。" };
    }
    if (baseRole !== "seer") {
      return { ok: false, error: "你的身份无法验人。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已完成夜晚行动。" };
    }
    const target = getTargetIdFromPayload(room, action.payload);
    if (!target || !isAlive(game, target)) {
      return { ok: false, error: "目标无效。" };
    }
    game.nightActions.seerChecks[player.id] = target;
    ensureNotes(game, player.id);
    const alignment = getAlignment(getRole(game, target));
    const result = alignment === "werewolves" ? "狼人" : alignment === "neutral" ? "中立" : "好人";
    game.notes[player.id].push(`你验了 ${getSeatRef(room, target)}，结果是：${result}。`);
    if (nightActionCompleted(game, player.id, baseRole, ruleSet)) {
      removePending(game, player.id);
    }
    handled = true;
  } else if (action.type === "guard_protect") {
    if (game.phase !== "night" || game.pending.kind !== "night") {
      return { ok: false, error: "当前阶段无法行动。" };
    }
    if (game.pending.nightRole !== "guard") {
      return { ok: false, error: "当前不是守卫行动时间。" };
    }
    if (baseRole !== "guard") {
      return { ok: false, error: "你的身份无法守护。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已完成夜晚行动。" };
    }
    const target = getTargetIdFromPayload(room, action.payload);
    if (!target || !isAlive(game, target)) {
      return { ok: false, error: "目标无效。" };
    }
    if (!ruleSet.guard.allowSelf && target === player.id) {
      return { ok: false, error: "当前规则不允许自守。" };
    }
    const last = game.guardLastTarget[player.id];
    if (!ruleSet.guard.allowConsecutive && last && last === target) {
      return { ok: false, error: "当前规则不允许连守同一目标。" };
    }
    game.guardLastTarget[player.id] = target;
    game.nightActions.guardProtects[player.id] = target;
    if (nightActionCompleted(game, player.id, baseRole, ruleSet)) {
      removePending(game, player.id);
    }
    handled = true;
  } else if (action.type === "witch_heal") {
    if (game.phase !== "night" || game.pending.kind !== "night") {
      return { ok: false, error: "当前阶段无法行动。" };
    }
    if (game.pending.nightRole !== "witch") {
      return { ok: false, error: "当前不是女巫行动时间。" };
    }
    if (baseRole !== "witch") {
      return { ok: false, error: "你的身份无法使用解药。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已完成夜晚行动。" };
    }
    const state = game.abilityState.witch[player.id];
    if (!state || state.healUsed) {
      return { ok: false, error: "解药已用完。" };
    }
    const use = getBooleanPayload(action.payload, "use");
    if (use) {
      const wolfTarget = selectTopTarget(countVotes(game.nightActions.wolfVotes));
      if (!wolfTarget) {
        return { ok: false, error: "今晚没有可救的目标。" };
      }
      if (wolfTarget === player.id) {
        if (!ruleSet.witch.allowSelfHeal) {
          return { ok: false, error: "当前规则不允许自救。" };
        }
        state.selfHealUsed = true;
      }
      state.healUsed = true;
    }
    game.nightActions.witchHeal[player.id] = use;
    if (nightActionCompleted(game, player.id, baseRole, ruleSet)) {
      removePending(game, player.id);
    }
    handled = true;
  } else if (action.type === "witch_poison") {
    if (game.phase !== "night" || game.pending.kind !== "night") {
      return { ok: false, error: "当前阶段无法行动。" };
    }
    if (game.pending.nightRole !== "witch") {
      return { ok: false, error: "当前不是女巫行动时间。" };
    }
    if (baseRole !== "witch") {
      return { ok: false, error: "你的身份无法使用毒药。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已完成夜晚行动。" };
    }
    const state = game.abilityState.witch[player.id];
    if (!state || state.poisonUsed) {
      return { ok: false, error: "毒药已用完。" };
    }
    const target = getTargetIdFromPayload(room, action.payload);
    if (!target) {
      if (!ruleSet.witch.poisonOptional) {
        return { ok: false, error: "当前规则必须使用毒药。" };
      }
      game.nightActions.witchPoison[player.id] = null;
    } else {
      if (!isAlive(game, target)) {
        return { ok: false, error: "目标无效。" };
      }
      state.poisonUsed = true;
      game.nightActions.witchPoison[player.id] = target;
    }
    if (nightActionCompleted(game, player.id, baseRole, ruleSet)) {
      removePending(game, player.id);
    }
    handled = true;
  } else if (action.type === "hunter_shoot") {
    if (game.pending.kind !== "hunter") {
      return { ok: false, error: "当前阶段无法开枪。" };
    }
    if (!hasPending(game, player.id)) {
      return { ok: false, error: "你已完成猎人行动。" };
    }
    if (baseRole !== "hunter") {
      return { ok: false, error: "你不是猎人。" };
    }
    const state = game.abilityState.hunter[player.id];
    if (!state?.canShoot) {
      return { ok: false, error: "你已经使用过开枪。" };
    }
    const target = getTargetIdFromPayload(room, action.payload);
    if (!target || !isAlive(game, target)) {
      return { ok: false, error: "目标无效。" };
    }
    state.canShoot = false;
    const dead = applyDeathDetails(game, [{ playerId: target, cause: "hunter_shoot" }]);
    syncRoomPlayers(room, game);
    const name = getSeatRef(room, target);
    events.push(pushPublicSystemMessage(room, game, `猎人开枪带走了 ${name}。`));
    if (dead.length === 0) {
      events.push(pushPublicSystemMessage(room, game, "猎人的子弹未命中。"));
    } else {
      mergePendingDeathDetails(game, dead);
    }
    removePending(game, player.id);
    handled = true;
  } else if (action.type === "skip") {
    if (game.pending.kind === "hunter") {
      if (baseRole !== "hunter") {
        return { ok: false, error: "你无法跳过该操作。" };
      }
      const state = game.abilityState.hunter[player.id];
      if (state) state.canShoot = false;
      removePending(game, player.id);
      handled = true;
    } else if (game.phase === "night" && game.pending.kind === "night") {
      if (baseRole !== "witch") {
        return { ok: false, error: "你无法跳过该操作。" };
      }
      const state = game.abilityState.witch[player.id];
      if (!state) {
        removePending(game, player.id);
        handled = true;
      } else {
        if (!hasOwn(game.nightActions.witchPoison, player.id)) {
          if (!ruleSet.witch.poisonOptional && !state.poisonUsed) {
            return { ok: false, error: "当前规则必须使用毒药。" };
          }
          game.nightActions.witchPoison[player.id] = null;
        }
        if (nightActionCompleted(game, player.id, baseRole, ruleSet)) {
          removePending(game, player.id);
        }
        handled = true;
      }
    } else {
      return { ok: false, error: "当前阶段无法跳过。" };
    }
  }

  if (!handled) {
    return { ok: false, error: "无效操作。" };
  }

  if (game.pending.required.length === 0) {
    if (game.pending.kind === "night") {
      const startIndex = (game.pending.nightIndex ?? -1) + 1;
      events.push(...setNightStep(game, room, ruleSet, startIndex));
    } else if (game.pending.kind === "day") {
      events.push(...startVote(game, room));
    } else if (game.pending.kind === "vote") {
      events.push(...resolveVote(game, room, ruleSet));
    } else if (game.pending.kind === "hunter") {
      events.push(...resolveHunter(game, room, ruleSet));
    } else if (game.pending.kind === "sheriff_signup") {
      events.push(...resolveSheriffSignup(game, room, ruleSet));
    } else if (game.pending.kind === "sheriff_speech") {
      events.push(...resolveSheriffSpeech(game, room));
    } else if (game.pending.kind === "sheriff_vote") {
      events.push(...resolveSheriffVote(game, room, ruleSet));
    } else if (game.pending.kind === "sheriff_pk") {
      events.push(...startSheriffVote(game, room, 2));
    } else if (game.pending.kind === "sheriff_transfer") {
      events.push(...resolveSheriffTransfer(game, room, ruleSet));
    } else if (game.pending.kind === "last_words") {
      events.push(...resolveLastWords(game, room, ruleSet));
    }
  }

  return { ok: true, events };
}

export function buildRoomStateView(params: {
  room: Room;
  game: GameState | null;
  viewerName?: string;
}) {
  const { room, game, viewerName } = params;
  const phase = game?.phase || "lobby";
  const day = game?.day || 0;
  const currentSpeakerId =
    game &&
    ["day", "sheriff_speech", "sheriff_pk"].includes(phase) &&
    game.pending.kind === phase &&
    game.pending.required.length > 0
      ? game.pending.required[0]
      : undefined;
  const players = room.players.map((p) => ({
    id: p.id,
    name: p.name,
    type: p.type,
    alive: game ? isAlive(game, p.id) : p.alive,
    seat: p.seat,
    personaId: p.personaId,
    model: p.model,
  }));

  let self;
  if (viewerName) {
    const player = room.players.find((p) => p.name === viewerName);
    if (player && game) {
      const ruleSet = getRuleSet(game.boardId);
      const role = game.roleAssignments[player.id];
      const baseRole = getBaseRole(role);
      const alive = isAlive(game, player.id);
      const notes = game.notes[player.id] || [];
      const canRevealRoles = !alive || game.phase === "end";
      const revealRoles = canRevealRoles
        ? room.players
            .slice()
            .sort((a, b) => a.seat - b.seat)
            .map((p) => ({
              id: p.id,
              seat: p.seat,
              roleName: getRoleName(game.roleAssignments[p.id]),
            }))
        : undefined;
      const availableActions: Array<{
        type: ActionInput["type"];
        label: string;
        required: boolean;
        targets?: Array<{ id: string; name: string }>;
        payload?: any;
      }> = [];

      const aliveTargets = players.filter((p) => p.alive && p.id !== player.id);

      if (alive) {
        if (["day", "sheriff_speech", "sheriff_pk"].includes(phase)) {
          if (game.pending.kind === phase && hasPending(game, player.id)) {
            availableActions.push({ type: "chat", label: "发言", required: false });
          }
        }

        if (
          phase === "sheriff_speech" &&
          game.pending.kind === "sheriff_speech" &&
          hasPending(game, player.id) &&
          game.sheriffCandidates.includes(player.id)
        ) {
          availableActions.push({ type: "sheriff_withdraw", label: "退水", required: false });
        }

        const canSelfDestruct =
          ruleSet.selfDestruct.enabled &&
          baseRole === "werewolf" &&
          (phase === "day" || (isSheriffElectionPhase(phase) && supportsSheriffDoubleExplosion(game)));
        if (canSelfDestruct) {
          availableActions.push({ type: "self_destruct", label: "自爆", required: false });
          if (isWolfKing(role) && aliveTargets.length > 0) {
            availableActions.push({
              type: "self_destruct",
              label: "自爆带人",
              required: false,
              targets: aliveTargets.map((target) => ({ id: target.id, name: target.name })),
            });
          }
        }

        if (phase === "sheriff_signup" && game.pending.kind === "sheriff_signup" && hasPending(game, player.id)) {
          availableActions.push({
            type: "sheriff_signup",
            label: "报名上警",
            required: true,
            payload: { join: true },
          });
          availableActions.push({
            type: "sheriff_signup",
            label: "不上警",
            required: true,
            payload: { join: false },
          });
        }

        if (
          phase === "sheriff_vote" &&
          game.pending.kind === "sheriff_vote" &&
          hasPending(game, player.id) &&
          !game.sheriffCandidates.includes(player.id)
        ) {
          const targets = game.sheriffCandidates
            .map((id) => players.find((p) => p.id === id))
            .filter(Boolean)
            .map((p) => ({ id: p!.id, name: p!.name }));
          availableActions.push({
            type: "sheriff_vote",
            label: "警长投票",
            required: true,
            targets,
          });
        }

        if (phase === "sheriff_judge" && game.pending.kind === "sheriff_judge" && hasPending(game, player.id)) {
          const targets = game.sheriffJudgeCandidates
            .map((id) => players.find((p) => p.id === id))
            .filter(Boolean)
            .map((p) => ({ id: p!.id, name: p!.name }));
          availableActions.push({
            type: "sheriff_judge",
            label: "裁决目标",
            required: true,
            targets,
          });
        }

        if (phase === "vote" && game.pending.kind === "vote" && hasPending(game, player.id)) {
          const targets = aliveTargets.map((p) => ({ id: p.id, name: p.name }));
          availableActions.push({
            type: "vote",
            label: "投票",
            required: true,
            targets,
          });
        }

        if (phase === "night" && canSeeWolfChat(game, player.id)) {
          availableActions.push({ type: "wolf_chat", label: "狼队私聊", required: false });
        }

        if (phase === "night" && game.pending.kind === "night" && hasPending(game, player.id)) {
          const aliveTargetsList = aliveTargets.map((p) => ({ id: p.id, name: p.name }));
          const isCurrentNightActor =
            (baseRole === "werewolf" && game.pending.nightRole === "wolf_kill") ||
            (baseRole === "seer" && game.pending.nightRole === "seer_check") ||
            (baseRole === "guard" && game.pending.nightRole === "guard") ||
            (baseRole === "witch" && game.pending.nightRole === "witch");
          if (isCurrentNightActor) {
          if (baseRole === "werewolf" && canJoinWolfKill(game, player.id)) {
            const targets = aliveTargetsList.filter((p) => !isWerewolfRole(getRole(game, p.id)));
            if (targets.length > 0) {
              availableActions.push({
                type: "wolf_kill",
                label: "选择猎杀目标",
                required: true,
                targets,
              });
            }
          }
          if (baseRole === "seer") {
            if (aliveTargetsList.length > 0) {
              availableActions.push({
                type: "seer_check",
                label: "选择验人目标",
                required: true,
                targets: aliveTargetsList,
              });
            }
          }
          if (baseRole === "guard") {
            let targets = aliveTargetsList;
            if (ruleSet.guard.allowSelf) {
              targets = [
                  { id: player.id, name: player.name },
                  ...aliveTargetsList,
                ];
              }
            const last = game.guardLastTarget[player.id];
            if (!ruleSet.guard.allowConsecutive && last) {
              targets = targets.filter((t) => t.id !== last);
            }
            if (targets.length > 0) {
              availableActions.push({
                type: "guard_protect",
                label: "选择守护目标",
                required: true,
                targets,
              });
            }
          }
          if (baseRole === "witch") {
            const state = game.abilityState.witch[player.id];
            if (state && !state.healUsed) {
              availableActions.push({
                  type: "witch_heal",
                  label: "是否使用解药",
                  required: true,
                });
            }
            if (state && !state.poisonUsed) {
              if (aliveTargetsList.length > 0) {
                availableActions.push({
                  type: "witch_poison",
                  label: "选择毒药目标",
                  required: !ruleSet.witch.poisonOptional,
                  targets: aliveTargetsList,
                });
              }
              if (ruleSet.witch.poisonOptional) {
                availableActions.push({ type: "skip", label: "不使用毒药", required: false });
              }
            }
          }
          }
        }
      }

      if (phase === "sheriff_transfer" && game.pending.kind === "sheriff_transfer" && hasPending(game, player.id)) {
        const targets = aliveTargets.map((p) => ({ id: p.id, name: p.name }));
        if (targets.length > 0) {
          availableActions.push({
            type: "sheriff_transfer",
            label: "移交警徽",
            required: true,
            targets,
          });
        }
        availableActions.push({
          type: "sheriff_transfer",
          label: "撕毁警徽",
          required: true,
          payload: { destroy: true },
        });
      }

      if (game.pending.kind === "hunter" && hasPending(game, player.id)) {
        const targets = aliveTargets.map((p) => ({ id: p.id, name: p.name }));
        availableActions.push({
          type: "hunter_shoot",
          label: "猎人开枪",
          required: true,
          targets,
        });
        availableActions.push({ type: "skip", label: "放弃开枪", required: false });
      }

      if (game.pending.kind === "last_words" && hasPending(game, player.id)) {
        availableActions.push({ type: "last_words", label: "发表遗言", required: true });
      }

      const wolfTeammates = canSeeWolfChat(game, player.id)
        ? room.players
            .filter(
              (p) =>
                p.id !== player.id &&
                game.aliveIds.includes(p.id) &&
                isWerewolfRole(game.roleAssignments[p.id]) &&
                canSeeWolfChat(game, p.id)
            )
            .map((p) => ({ id: p.id, name: p.name, seat: p.seat }))
        : undefined;

      self = {
        playerId: player.id,
        role: role || "unknown",
        roleName: role ? getRoleName(role) : undefined,
        roleBaseName: role ? getRoleName(getBaseRole(role)) : undefined,
        alive,
        canSeeWolfChat: canSeeWolfChat(game, player.id),
        wolfTeammates,
        revealRoles,
        notes,
        availableActions,
      };
    }
  }

  return {
    room,
    phase,
    day,
    currentSpeakerId,
    sheriffId: game?.sheriffId,
    sheriffExplosionCount: game?.sheriffExplosionCount,
    sheriffElectionResume: game?.sheriffElectionResume,
    sheriffBadgeSwallowed: Boolean((game?.sheriffExplosionCount || 0) >= 2),
    chatHistory: (game?.transcript || [])
      .filter((message) => message.channel === "public")
      .map((message) => ({
        id: message.id,
        ts: message.ts,
        text: message.text,
        speaker: message.playerName,
        playerId: message.playerId,
        speakerType: message.speakerType,
      })),
    wolfChatHistory:
      game && self?.canSeeWolfChat
        ? game.transcript
            .filter((message) => message.channel === "wolf")
            .map((message) => ({
              id: message.id,
              ts: message.ts,
              text: message.text,
              speaker: message.playerName,
              playerId: message.playerId,
              speakerType: message.speakerType,
            }))
        : [],
    players,
    self,
  };
}
