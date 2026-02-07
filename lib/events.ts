import { RoomEvent } from "./types";

type Listener = (event: RoomEvent) => void;

type RoomListeners = {
  listeners: Set<Listener>;
};

const rooms = new Map<string, RoomListeners>();

function getRoom(roomId: string) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, { listeners: new Set() });
  }
  return rooms.get(roomId)!;
}

export function publishRoomEvent(roomId: string, event: RoomEvent) {
  const room = getRoom(roomId);
  for (const listener of room.listeners) {
    listener(event);
  }
}

export function subscribeRoom(roomId: string, listener: Listener) {
  const room = getRoom(roomId);
  room.listeners.add(listener);
  return () => {
    room.listeners.delete(listener);
  };
}
