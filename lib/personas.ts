import fs from "node:fs/promises";
import path from "node:path";
import { Persona } from "./types";

const PERSONAS_FILE = path.join(process.cwd(), "data", "personas.json");

export async function listPersonas(): Promise<Persona[]> {
  try {
    const data = await fs.readFile(PERSONAS_FILE, "utf8");
    return JSON.parse(data) as Persona[];
  } catch (error: any) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

export async function getPersona(personaId: string): Promise<Persona | null> {
  const personas = await listPersonas();
  return personas.find((p) => p.id === personaId) || null;
}
