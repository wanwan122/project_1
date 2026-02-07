import { RoleDefinition } from "./types";

export const roleDefinition: RoleDefinition = {
  id: "wild_child",
  aiPrompt:
    "你是野孩子（混血儿）。首夜选择一名榜样，你的胜利条件与榜样绑定，但你不知道其具体身份，且榜样也不知道你混了他。你不参与狼聊、不参与狼刀；放逐投票不能投给榜样。",
  canSeeWolfChat: () => false,
  seerResult: () => "good",
};
