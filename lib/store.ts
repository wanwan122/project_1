import fs from "node:fs/promises";
import path from "node:path";
import { Room, GameState, ChatMessage, RoomEvent } from "./types";
import { traceLog } from "./trace";

const DATA_DIR = path.join(process.cwd(), "data");
const ROOMS_FILE = path.join(DATA_DIR, "rooms.jsonl");

const fileLocks = new Map<string, Promise<void>>();
const roomLocks = new Map<string, Promise<void>>();

type RoomRecord =
  | { type: "room"; room: Room; ts?: number }
  | { type: "room_deleted"; roomId: string; ts?: number };

declare global {
  // eslint-disable-next-line no-var
  var __PROJECT1_BOOT_TERMINATION_DONE__: boolean | undefined;
  // eslint-disable-next-line no-var
  var __PROJECT1_BOOT_TERMINATION_PROMISE__: Promise<void> | undefined;
}

async function ensureDir(dir: string) {
  await fs.mkdir(dir, { recursive: true });
}

export async function ensureDataDirs() {
  await ensureDir(DATA_DIR);
  await ensureDir(path.join(DATA_DIR, "games"));
  await ensureDir(path.join(DATA_DIR, "memory"));
}

async function withFileLock<T>(filePath: string, action: () => Promise<T>): Promise<T> {
  const previous = fileLocks.get(filePath) || Promise.resolve();
  let release: () => void = () => undefined;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  fileLocks.set(filePath, previous.then(() => next));
  await previous;
  try {
    return await action();
  } finally {
    release();
    if (fileLocks.get(filePath) === next) {
      fileLocks.delete(filePath);
    }
  }
}

export async function appendJsonl(filePath: string, record: unknown) {
  await ensureDir(path.dirname(filePath));
  const line = JSON.stringify(record);
  await withFileLock(filePath, async () => {
    await fs.appendFile(filePath, `${line}\n`, "utf8");
  });
}

export async function withRoomLock<T>(
  roomId: string,
  action: () => Promise<T>
): Promise<T> {
  const previous = roomLocks.get(roomId) || Promise.resolve();
  let release: () => void = () => undefined;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  roomLocks.set(roomId, previous.then(() => next));
  await previous;
  try {
    return await action();
  } finally {
    release();
    if (roomLocks.get(roomId) === next) {
      roomLocks.delete(roomId);
    }
  }
}

export async function readJsonl<T>(filePath: string): Promise<T[]> {
  try {
    const data = await fs.readFile(filePath, "utf8");
    return data
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T);
  } catch (error: any) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

export async function readLastJsonlLines<T>(filePath: string, limit: number): Promise<T[]> {
  try {
    const data = await fs.readFile(filePath, "utf8");
    const lines = data
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const sliced = lines.slice(-limit);
    return sliced.map((line) => JSON.parse(line) as T);
  } catch (error: any) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

function materializeRooms(records: RoomRecord[]) {
  const map = new Map<string, Room>();
  for (const record of records) {
    if (record.type === "room" && record.room?.id) {
      map.set(record.room.id, record.room);
      continue;
    }
    if (record.type === "room_deleted" && record.roomId) {
      map.delete(record.roomId);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
}

async function terminateInGameRoomsOnBoot() {
  await ensureDataDirs();
  const records = await readJsonl<RoomRecord>(ROOMS_FILE);
  const rooms = materializeRooms(records);
  const activeRooms = rooms.filter((room) => room.status === "in_game");
  if (activeRooms.length === 0) {
    traceLog("store.boot_cleanup.skip", { reason: "no_in_game_rooms" });
    return;
  }

  traceLog("store.boot_cleanup.start", {
    activeRoomCount: activeRooms.length,
    activeRoomIds: activeRooms.map((room) => room.id),
  });

  for (const room of activeRooms) {
    const endedRoom: Room = { ...room, status: "ended" };
    await appendJsonl(ROOMS_FILE, { type: "room", room: endedRoom, ts: Date.now() });

    if (room.gameId) {
      const game = await loadGameState(room.gameId);
      if (game && game.phase !== "end") {
        game.phase = "end";
        game.result = {
          winners: "neutral",
          reason: "服务器重启，已终止本局",
        };
        await saveGameState(game);
        await appendGameEvents(game.id, [
          {
            type: "system",
            data: { ts: Date.now(), text: "服务器重启，本局已终止。" },
          },
          {
            type: "phase",
            data: { ts: Date.now(), phase: "end", day: game.day },
          },
        ]);
      }
    }

    traceLog("store.boot_cleanup.room_ended", {
      roomId: room.id,
      gameId: room.gameId || null,
    });
  }
}

async function ensureBootTerminationOnce() {
  if (globalThis.__PROJECT1_BOOT_TERMINATION_DONE__) return;
  if (!globalThis.__PROJECT1_BOOT_TERMINATION_PROMISE__) {
    globalThis.__PROJECT1_BOOT_TERMINATION_PROMISE__ = terminateInGameRoomsOnBoot()
      .catch((error) => {
        traceLog("store.boot_cleanup.error", {
          error: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => {
        globalThis.__PROJECT1_BOOT_TERMINATION_DONE__ = true;
        globalThis.__PROJECT1_BOOT_TERMINATION_PROMISE__ = undefined;
      });
  }
  await globalThis.__PROJECT1_BOOT_TERMINATION_PROMISE__;
}

export async function saveRoom(room: Room) {
  await appendJsonl(ROOMS_FILE, { type: "room", room, ts: Date.now() });
}

export async function deleteRoom(roomId: string) {
  await appendJsonl(ROOMS_FILE, { type: "room_deleted", roomId, ts: Date.now() });
}

export async function getRooms(): Promise<Room[]> {
  await ensureBootTerminationOnce();
  const records = await readJsonl<RoomRecord>(ROOMS_FILE);
  return materializeRooms(records);
}

export async function getRoomById(roomId: string): Promise<Room | null> {
  const rooms = await getRooms();
  return rooms.find((room) => room.id === roomId) || null;
}

export async function saveGameState(game: GameState) {
  const gameDir = path.join(DATA_DIR, "games", game.id);
  await ensureDir(gameDir);
  const finalPath = path.join(gameDir, "state.json");
  const tmpPath = path.join(gameDir, `state.${Date.now()}.${process.pid}.tmp`);
  await fs.writeFile(tmpPath, JSON.stringify(game, null, 2), "utf8");
  await fs.rename(tmpPath, finalPath);
}

export async function loadGameState(gameId: string): Promise<GameState | null> {
  const statePath = path.join(DATA_DIR, "games", gameId, "state.json");
  try {
    const data = await fs.readFile(statePath, "utf8");
    return JSON.parse(data) as GameState;
  } catch (error: any) {
    if (error?.code === "ENOENT") return null;
    if (error instanceof SyntaxError) {
      traceLog("store.load_game_state.syntax_error", {
        gameId,
        path: statePath,
        message: error.message,
      });
      return null;
    }
    throw error;
  }
}

export async function appendGameEvent(gameId: string, event: RoomEvent | ChatMessage) {
  await appendGameEvents(gameId, [event]);
}

export async function appendGameEvents(
  gameId: string,
  events: Array<RoomEvent | ChatMessage>
) {
  if (events.length === 0) return;
  const gameDir = path.join(DATA_DIR, "games", gameId);
  await ensureDir(gameDir);
  const filePath = path.join(gameDir, "events.jsonl");
  const lines = events.map((event) => JSON.stringify(event)).join("\n");
  await withFileLock(filePath, async () => {
    await fs.appendFile(filePath, `${lines}\n`, "utf8");
  });
}
