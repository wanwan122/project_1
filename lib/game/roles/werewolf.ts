import { RoleDefinition } from "./types";

export const roleDefinition: RoleDefinition = {
  id: "werewolf",
  aiPrompt: "你是狼人，夜晚与狼队交流并选择击杀目标。",
  canSeeWolfChat: () => true,
};
