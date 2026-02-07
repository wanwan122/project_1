import { RoleDefinition } from "./types";

export const roleDefinition: RoleDefinition = {
  id: "wolf_beauty",
  aiPrompt:
    "你是狼美人，夜晚参与狼刀后可魅惑一名玩家。你不可自爆、不可自刀，且不可连续两晚魅惑同一目标。你被放逐或被枪/毒出局时，被魅惑目标会殉情出局；被骑士决斗出局时按单死处理。",
  canSeeWolfChat: () => true,
};
