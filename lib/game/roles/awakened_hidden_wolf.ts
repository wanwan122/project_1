import { RoleDefinition } from "./types";

export const roleDefinition: RoleDefinition = {
  id: "awakened_hidden_wolf",
  aiPrompt:
    "你是觉醒隐狼，不可自爆，不见狼且不参与狼聊和常规狼刀。你可在任意夜晚一次性模仿一名玩家，模仿当夜获得其身份、次夜起获得其技能；模仿狼人后仍不加入常规狼聊与狼刀，仅在其余狼人全部出局后可夜间刀人。",
  canSeeWolfChat: () => false,
  seerResult: (game, playerId) => (game.awakenedHiddenWolf?.[playerId] ? "wolf" : "good"),
};
