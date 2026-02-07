import { PhaseId, NightStepId } from "@/lib/types";

export type RuleSet = {
  id: string;
  phases: PhaseId[];
  nightOrder: NightStepId[];
  sheriff: {
    enabled: boolean;
    firstDayOnly: boolean;
    pkEnabled: boolean;
    voteTieBreakBySheriff: boolean;
    sheriffVoteWeight: number;
    transferOnDeath: boolean;
    transferAutoDestroy: boolean;
  };
  guard: {
    allowSelf: boolean;
    allowConsecutive: boolean;
  };
  witch: {
    allowSelfHeal: boolean;
    poisonOptional: boolean;
    revealWolfTargetWithoutHeal: boolean;
    healAndGuardBreaks: boolean;
  };
  lastWords: {
    firstNightOnly: boolean;
    voteOut: boolean;
  };
  selfDestruct: {
    enabled: boolean;
    endDayImmediately: boolean;
    aiPrompt: boolean;
  };
  winConditions: {
    allowNeutral: boolean;
  };
  crow: {
    voteWeight: number;
  };
};

const BASE_PHASES: PhaseId[] = ["night", "day", "vote"];

const BASE_RULESET: RuleSet = {
  id: "default",
  phases: BASE_PHASES,
  nightOrder: ["guard", "wolf_kill", "seer_check", "witch"],
  sheriff: {
    enabled: true,
    firstDayOnly: true,
    pkEnabled: true,
    voteTieBreakBySheriff: true,
    sheriffVoteWeight: 2,
    transferOnDeath: true,
    transferAutoDestroy: true,
  },
  guard: {
    allowSelf: true,
    allowConsecutive: false,
  },
  witch: {
    allowSelfHeal: false,
    poisonOptional: true,
    revealWolfTargetWithoutHeal: false,
    healAndGuardBreaks: true,
  },
  lastWords: {
    firstNightOnly: true,
    voteOut: true,
  },
  selfDestruct: {
    enabled: true,
    endDayImmediately: true,
    aiPrompt: true,
  },
  winConditions: {
    allowNeutral: true,
  },
  crow: {
    voteWeight: 1,
  },
};

const RULESET_MAP: Record<string, Partial<RuleSet>> = {
  classic_10: {
    nightOrder: ["guard", "wolf_kill", "seer_check", "witch"],
    selfDestruct: { enabled: true, endDayImmediately: true, aiPrompt: true },
  },
  wolf_king_12: {
    nightOrder: ["seer_check", "wolf_kill", "guard", "witch"],
    selfDestruct: { enabled: true, endDayImmediately: true, aiPrompt: true },
  },
  knight_12: {
    nightOrder: ["guard", "wolf_kill", "seer_check", "witch"],
    selfDestruct: { enabled: true, endDayImmediately: true, aiPrompt: true },
  },
  wild_child_12: {
    nightOrder: ["wild_child_pick", "guard", "wolf_kill", "seer_check", "witch"],
    selfDestruct: { enabled: true, endDayImmediately: true, aiPrompt: true },
  },
  miracle_merchant_12: {
    nightOrder: ["guard", "wolf_kill", "seer_check", "witch", "miracle_give"],
    selfDestruct: { enabled: true, endDayImmediately: true, aiPrompt: true },
  },
  cupid_12: {
    nightOrder: [
      "cupid_link",
      "admirer_link",
      "seer_check",
      "dreamer_peek",
      "crow_mark",
      "wolf_shaman_check",
      "nightmare_block",
      "time_queen_kill",
      "wolf_kill",
      "witch",
    ],
    selfDestruct: { enabled: true, endDayImmediately: true, aiPrompt: true },
  },
  cupid_10: {
    nightOrder: [
      "cupid_link",
      "admirer_link",
      "seer_check",
      "dreamer_peek",
      "crow_mark",
      "nightmare_block",
      "time_queen_kill",
      "wolf_kill",
      "witch",
    ],
    selfDestruct: { enabled: true, endDayImmediately: true, aiPrompt: true },
  },
  mechanical_wolf_12: {
    nightOrder: ["guard", "wolf_kill", "psychic_peek", "witch"],
    selfDestruct: { enabled: false, endDayImmediately: true, aiPrompt: true },
  },
  gravekeeper_12: {
    nightOrder: ["gargoyle_check", "wolf_kill", "seer_check", "witch"],
    selfDestruct: { enabled: false, endDayImmediately: true, aiPrompt: true },
  },
  mirror_maze_12: {
    nightOrder: ["guard", "wolf_kill", "mirror_check", "witch"],
    selfDestruct: { enabled: false, endDayImmediately: true, aiPrompt: true },
  },
  masquerade_12: {
    nightOrder: ["dancer_select", "wolf_kill", "seer_check", "witch"],
    selfDestruct: { enabled: false, endDayImmediately: true, aiPrompt: true },
  },
};

export function getRuleSet(boardId: string): RuleSet {
  const override = RULESET_MAP[boardId];
  if (!override) return { ...BASE_RULESET, id: boardId };
  return {
    ...BASE_RULESET,
    ...override,
    id: boardId,
    sheriff: { ...BASE_RULESET.sheriff, ...override.sheriff },
    guard: { ...BASE_RULESET.guard, ...override.guard },
    witch: { ...BASE_RULESET.witch, ...override.witch },
    lastWords: { ...BASE_RULESET.lastWords, ...override.lastWords },
    selfDestruct: { ...BASE_RULESET.selfDestruct, ...override.selfDestruct },
    winConditions: { ...BASE_RULESET.winConditions, ...override.winConditions },
    crow: { ...BASE_RULESET.crow, ...override.crow },
  };
}
