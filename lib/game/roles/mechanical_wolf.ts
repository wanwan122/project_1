import { RoleDefinition } from "./types";

export const roleDefinition: RoleDefinition = {
  id: "mechanical_wolf",
  aiPrompt:
    "你是机械狼，不可自爆，且与普通狼人互不相认（不参与狼聊）。你可选择一名其他玩家学习其身份与技能，学习当夜不能使用新技能，从下一夜开始生效；普通狼人全部出局后你才能执行狼刀。若学习狼人，则额外获得一次性双刀机会。",
  canSeeWolfChat: () => false,
};
