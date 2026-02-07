import fs from "node:fs/promises";
import path from "node:path";

export type RoleDefinition = {
  id: string;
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

const ROLES_FILE = path.join(process.cwd(), "data", "roles.json");

export async function listRoles(): Promise<RoleDefinition[]> {
  try {
    const data = await fs.readFile(ROLES_FILE, "utf8");
    return JSON.parse(data) as RoleDefinition[];
  } catch (error: any) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}
