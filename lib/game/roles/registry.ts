import fs from "node:fs";
import path from "node:path";
import { Alignment, BaseRoleId, GameState, RoleId } from "@/lib/types";
import { getRoleDefinition } from "./index";
import type { SeerResult } from "./types";

export type RoleMeta = {
  id: RoleId;
  name: string;
  camp: "好人" | "狼人" | "中立";
  category: string;
  description: string;
  implemented: boolean;
  tags: string[];
  wolfPack?: {
    canSeeWolfChat?: boolean;
  };
};

export type BaseRole = BaseRoleId;

const ROLES_FILE = path.join(process.cwd(), "data", "roles.json");

const ROLE_LIST: RoleMeta[] = JSON.parse(fs.readFileSync(ROLES_FILE, "utf8"));

const ROLE_MAP = new Map(ROLE_LIST.map((role) => [role.id, role]));

const IMPLEMENTED_BASE = new Set([
  "villager",
  "werewolf",
  "seer",
  "witch",
  "guard",
  "hunter",
]);

export function listRoleMeta() {
  return ROLE_LIST;
}

export function getRoleMeta(roleId: RoleId): RoleMeta | null {
  return ROLE_MAP.get(roleId) || null;
}

export function getRoleName(roleId: RoleId) {
  return getRoleMeta(roleId)?.name || roleId;
}

export function getRoleCategory(roleId: RoleId) {
  return getRoleMeta(roleId)?.category || "";
}

export function isGodRole(roleId: RoleId) {
  return getRoleCategory(roleId) === "神职";
}

export function getAlignment(roleId: RoleId): Alignment {
  const camp = getRoleMeta(roleId)?.camp;
  if (camp === "狼人") return "werewolves";
  if (camp === "中立") return "neutral";
  return "villagers";
}

export function isImplementedRole(roleId: RoleId) {
  return Boolean(getRoleMeta(roleId)?.implemented);
}

export function getBaseRole(roleId: RoleId): BaseRole {
  if (IMPLEMENTED_BASE.has(roleId)) return roleId as BaseRole;
  const camp = getRoleMeta(roleId)?.camp;
  if (camp === "狼人") return "werewolf";
  if (camp === "中立") return "neutral";
  return "villager";
}

export function isWerewolfRole(roleId: RoleId) {
  return getBaseRole(roleId) === "werewolf";
}

export function getRolePrompt(roleId: RoleId) {
  return getRoleDefinition(roleId)?.aiPrompt || "你的身份较为隐蔽，请保持冷静发言。";
}

export function canSeeWolfChat(game: GameState, playerId: string) {
  const roleId = game.roleAssignments[playerId];
  const canSeeByMeta = getRoleMeta(roleId)?.wolfPack?.canSeeWolfChat;
  if (typeof canSeeByMeta === "boolean") return canSeeByMeta;
  const def = getRoleDefinition(roleId);
  if (def?.canSeeWolfChat) return def.canSeeWolfChat(game, playerId);
  return isWerewolfRole(roleId);
}

export function canJoinWolfKill(game: GameState, playerId: string) {
  return canSeeWolfChat(game, playerId);
}

export function getSeerResult(game: GameState, targetId: string): SeerResult {
  const roleId = game.roleAssignments[targetId];
  const def = getRoleDefinition(roleId);
  if (def?.seerResult) return def.seerResult(game, targetId);
  const alignment = getAlignment(roleId);
  if (alignment === "werewolves") return "wolf";
  if (alignment === "neutral") return "neutral";
  return "good";
}
