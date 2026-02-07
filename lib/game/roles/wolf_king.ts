import { RoleDefinition } from "./types";

export const roleDefinition: RoleDefinition = {
  id: "wolf_king",
  aiPrompt: "你是白狼王，夜晚参与狼刀；仅在白天自爆时可带走一名玩家，非自爆出局不触发带人。",
  canSeeWolfChat: () => true
};
