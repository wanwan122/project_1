import path from "node:path";
import { MemoryEntry } from "./types";
import { appendJsonl, readLastJsonlLines } from "./store";

const MEMORY_DIR = path.join(process.cwd(), "data", "memory");

function memoryFile(personaId: string, model: string) {
  const safeModel = model.replace(/[^a-zA-Z0-9._-]/g, "_");
  return path.join(MEMORY_DIR, `${personaId}__${safeModel}.jsonl`);
}

export async function appendMemory(
  personaId: string,
  model: string,
  entry: MemoryEntry
) {
  await appendJsonl(memoryFile(personaId, model), entry);
}

export async function loadMemory(personaId: string, model: string, limit = 20) {
  return readLastJsonlLines<MemoryEntry>(memoryFile(personaId, model), limit);
}
