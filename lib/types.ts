export type RoleId = string;

export type BaseRoleId =
  | "villager"
  | "werewolf"
  | "seer"
  | "witch"
  | "guard"
  | "hunter"
  | "neutral";

export type Alignment = "villagers" | "werewolves" | "neutral";

export type PhaseId =
  | "lobby"
  | "night"
  | "sheriff_signup"
  | "sheriff_speech"
  | "sheriff_vote"
  | "sheriff_pk"
  | "sheriff_judge"
  | "sheriff_transfer"
  | "last_words"
  | "day"
  | "vote"
  | "hunter"
  | "end";

export type NightStepId =
  | "wild_child_pick"
  | "cupid_link"
  | "admirer_link"
  | "guard"
  | "wolf_kill"
  | "seer_check"
  | "dreamer_peek"
  | "crow_mark"
  | "wolf_shaman_check"
  | "nightmare_block"
  | "time_queen_kill"
  | "psychic_peek"
  | "gargoyle_check"
  | "mirror_check"
  | "dancer_select"
  | "witch"
  | "miracle_give";

export type PlayerType = "human" | "ai";

export type Player = {
  id: string;
  name: string;
  type: PlayerType;
  personaId?: string;
  model?: string;
  seat: number;
  alive: boolean;
};

export type RoomStatus = "lobby" | "in_game" | "ended";

export type Room = {
  id: string;
  name: string;
  boardId: string;
  maxPlayers: number;
  status: RoomStatus;
  createdAt: number;
  createdBy: string;
  players: Player[];
  gameId?: string;
};

export type ActionType =
  | "chat"
  | "wolf_chat"
  | "ready"
  | "vote"
  | "wolf_kill"
  | "seer_check"
  | "guard_protect"
  | "witch_heal"
  | "witch_poison"
  | "hunter_shoot"
  | "knight_duel"
  | "sheriff_signup"
  | "sheriff_direction"
  | "sheriff_withdraw"
  | "sheriff_vote"
  | "sheriff_judge"
  | "sheriff_transfer"
  | "last_words"
  | "self_destruct"
  | "wild_child_pick"
  | "miracle_give"
  | "miracle_use"
  | "cupid_link"
  | "admirer_link"
  | "crow_mark"
  | "dreamer_peek"
  | "nightmare_block"
  | "wolf_shaman_check"
  | "time_queen_kill"
  | "gargoyle_check"
  | "gravekeeper_info"
  | "mirror_check"
  | "dancer_select"
  | "skip";

export type ActionInput = {
  type: ActionType;
  payload?: any;
};

export type DeathCause =
  | "wolf_kill"
  | "poison"
  | "vote"
  | "self_destruct"
  | "wolf_king_take"
  | "hunter_shoot";

export type PendingDeathDetail = {
  playerId: string;
  cause: DeathCause;
};

export type PostDeathCause = "night" | "vote" | "self_destruct" | "hunter" | "duel";

export type GameState = {
  id: string;
  roomId: string;
  boardId: string;
  phase: PhaseId;
  day: number;
  aliveIds: string[];
  roleAssignments: Record<string, RoleId>;
  nightActions: {
    wolfVotes: Record<string, string | null>;
    seerChecks: Record<string, string | null>;
    guardProtects: Record<string, string | null>;
    witchHeal: Record<string, boolean>;
    witchPoison: Record<string, string | null>;
    cupidLinks: Record<string, string[] | null>;
    admirerLinks: Record<string, string | null>;
    wildChildPicks: Record<string, string | null>;
    miracleGives: Record<string, string | null>;
    dreamerPeeks: Record<string, string | null>;
    crowMarks: Record<string, string | null>;
    wolfShamanChecks: Record<string, string | null>;
    nightmareBlocks: Record<string, string | null>;
    timeQueenKills: Record<string, string | null>;
    gargoyleChecks: Record<string, string | null>;
    mirrorChecks: Record<string, string | null>;
    dancerSelects: Record<string, string[] | null>;
  };
  voteActions: Record<string, string | null>;
  sheriffId?: string;
  sheriffCandidates: string[];
  sheriffVotes: Record<string, string | null>;
  sheriffRound: 1 | 2;
  sheriffJudgeCandidates: string[];
  sheriffExplosionCount?: number;
  sheriffElectionResume?: {
    phase: "sheriff_signup" | "sheriff_speech" | "sheriff_vote" | "sheriff_pk";
    candidates: string[];
    round: 1 | 2;
  };
  abilityState: {
    witch: Record<
      string,
      { healUsed: boolean; poisonUsed: boolean; selfHealUsed: boolean }
    >;
    hunter: Record<string, { canShoot: boolean }>;
  };
  guardLastTarget: Record<string, string | null>;
  notes: Record<string, string[]>;
  daySpoken: Record<string, number>;
  nightWolfSpoken: Record<string, number>;
  wolfChatOrderDay?: number;
  wolfChatOrder?: string[];
  wolfChatCursor?: number;
  wolfChatOpenDay?: number;
  wolfChatDeadline?: number;
  wolfChatClosedDay?: number;
  wolfChatIds: string[];
  lovers?: [string, string];
  admirerTargetId?: string;
  wildChildIdolId?: string;
  wildChildTurned?: Record<string, boolean>;
  crowMarkedId?: string;
  crowMarkedDay?: number;
  nightmareBlockedId?: string;
  timeQueenUsed?: Record<string, boolean>;
  miracleGift?: {
    giverId: string;
    targetId: string;
    ability: "seer" | "guard" | "witch";
    used: boolean;
  };
  mechanicalWolfShieldUsed?: Record<string, boolean>;
  awakenedHiddenWolf?: Record<string, boolean>;
  dancerLastTargets?: Record<string, string[]>;
  lastNightDeaths?: string[];
  idiotRevealed?: Record<string, boolean>;
  knightUsed?: Record<string, boolean>;
  pendingDeaths: string[];
  pendingDeathCause?: PostDeathCause;
  pendingDeathDetails?: PendingDeathDetail[];
  deferredFirstNightDeaths?: PendingDeathDetail[];
  deferredFirstNightSourceDay?: number;
  pendingLastWordsIds?: string[];
  pendingDeathSteps?: {
    hunterDone: boolean;
    sheriffTransferDone: boolean;
    lastWordsDone: boolean;
  };
  pending: {
    kind: PhaseId | null;
    required: string[];
    nextPhase?: PhaseId;
    dayStartMode?: "flow" | "direct";
    nightRole?: NightStepId;
    nightIndex?: number;
  };
  transcript: ChatMessage[];
  stateTimeline?: Array<{
    ts: number;
    tag: string;
    text: string;
  }>;
  result?: {
    winners: Alignment;
    reason: string;
  };
};

export type ChatChannel = "public" | "wolf";

export type ChatMessage = {
  id: string;
  ts: number;
  roomId: string;
  playerId: string;
  playerName: string;
  speakerType: PlayerType | "system";
  channel: ChatChannel;
  text: string;
};

export type Persona = {
  id: string;
  name: string;
  summary: string;
  traits: string[];
  prompt: string;
};

export type MemoryEntry = {
  ts: number;
  sourceGameId: string;
  text: string;
};

export type RoomEvent =
  | { type: "room_state"; data: RoomStateView }
  | { type: "chat"; data: ChatMessage }
  | { type: "wolf_chat"; data: ChatMessage }
  | { type: "system"; data: { ts: number; text: string } }
  | { type: "phase"; data: { ts: number; phase: PhaseId; day: number } }
  | { type: "error"; data: { ts: number; message: string } };

export type RoomStateView = {
  room: Room;
  phase: PhaseId;
  day: number;
  currentSpeakerId?: string;
  speakingMode?: "sheriff" | "random";
  speakingDirection?: "left" | "right";
  speakingStartId?: string;
  sheriffId?: string;
  sheriffExplosionCount?: number;
  sheriffElectionResume?: {
    phase: "sheriff_signup" | "sheriff_speech" | "sheriff_vote" | "sheriff_pk";
    candidates: string[];
    round: 1 | 2;
  };
  sheriffBadgeSwallowed?: boolean;
  chatHistory?: Array<{
    id: string;
    ts: number;
    text: string;
    speaker: string;
    playerId?: string;
    speakerType?: PlayerType | "system";
  }>;
  wolfChatHistory?: Array<{
    id: string;
    ts: number;
    text: string;
    speaker: string;
    playerId?: string;
    speakerType?: PlayerType | "system";
  }>;
  players: Array<{
    id: string;
    name: string;
    type: PlayerType;
    alive: boolean;
    seat: number;
    personaId?: string;
    model?: string;
  }>;
  self?: {
    playerId: string;
    role: RoleId | "unknown";
    roleName?: string;
    roleBaseName?: string;
    alive: boolean;
    canSeeWolfChat?: boolean;
    wolfTeammates?: Array<{
      id: string;
      name: string;
      seat: number;
    }>;
    revealRoles?: Array<{
      id: string;
      seat: number;
      roleName: string;
    }>;
    notes: string[];
    availableActions: Array<{
      type: ActionType;
      label: string;
      required: boolean;
      targets?: Array<{ id: string; name: string }>;
      payload?: any;
    }>;
  };
};
