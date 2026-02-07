import { RoleDefinition } from "./types";

export const roleDefinition: RoleDefinition = {
  id: "mask",
  aiPrompt:
    "你是假面，狼人阵营，不入狼队，不参与狼聊与常规狼刀。你在舞者之后行动，可询问一名玩家是否进舞池，并可选择给任意一名玩家发放面具（可空过）；若该玩家当夜在舞池中，则其舞池结算阵营会被改变。你不能连续两晚给同一名玩家发面具；三名普通狼人全部出局后你可带刀。",
  canSeeWolfChat: () => false,
};
