import { RoleDefinition } from "./types";

export const roleDefinition: RoleDefinition = {
  id: "gargoyle",
  aiPrompt:
    "你是石像鬼，与小狼互不相认，不参与狼聊与常规狼刀。你每晚可查验一名玩家的具体身份；当其他狼人全部出局后，你获得夜间刀人资格。",
  canSeeWolfChat: () => false,
};
