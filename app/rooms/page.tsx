"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type Board = {
  id: string;
  name: string;
  description: string;
  playerCount: number;
};

type Room = {
  id: string;
  name: string;
  boardId: string;
  maxPlayers: number;
  status: string;
  createdAt: number;
  players: Array<{ name: string }>;
};

export default function RoomsPage() {
  const router = useRouter();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [roomName, setRoomName] = useState("");
  const [boardId, setBoardId] = useState("");
  const [maxPlayers, setMaxPlayers] = useState("");
  const [error, setError] = useState("");
  const [userRole, setUserRole] = useState<"admin" | "user" | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!res.ok) {
          router.push("/");
          return;
        }
        const data = await res.json();
        setUserRole(data.user.role);
      })
      .catch(() => router.push("/"));
  }, [router]);

  const loadRooms = () => {
    fetch("/api/rooms")
      .then((res) => res.json())
      .then((data) => setRooms(data.rooms || []))
      .catch(() => setRooms([]));
  };

  const loadBoards = () => {
    fetch("/api/boards")
      .then((res) => res.json())
      .then((data) => {
        setBoards(data.boards || []);
        if (data.boards?.length && !boardId) setBoardId(data.boards[0].id);
      })
      .catch(() => setBoards([]));
  };

  useEffect(() => {
    loadRooms();
    loadBoards();
  }, []);

  const selectedBoard = useMemo(
    () => boards.find((b) => b.id === boardId),
    [boards, boardId]
  );

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: roomName,
        boardId,
        maxPlayers: maxPlayers ? Number(maxPlayers) : undefined,
      }),
    });
    if (!res.ok) {
      setError(await res.text());
      return;
    }
    setRoomName("");
    setMaxPlayers("");
    loadRooms();
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
  };

  const handleDeleteRoom = async (roomId: string) => {
    if (!window.confirm("确认删除这个房间吗？删除后将从列表移除。")) {
      return;
    }
    setError("");
    const res = await fetch(`/api/rooms/${roomId}`, { method: "DELETE" });
    if (!res.ok) {
      setError(await res.text());
      return;
    }
    loadRooms();
  };

  const statusMap: Record<string, string> = {
    lobby: "等待中",
    in_game: "进行中",
    ended: "已结束",
  };

  return (
    <div className="page">
      <div className="topbar">
        <div className="hero-title">AI 狼人杀</div>
        <div className="topbar-actions">
          <button className="btn ghost" onClick={handleLogout}>
            退出登录
          </button>
        </div>
      </div>

      <div className="grid">
        <div className="card">
          <h2 className="section-title">创建房间</h2>
          {userRole !== "admin" ? (
            <div className="muted">你没有创建房间权限。</div>
          ) : (
            <form onSubmit={handleCreate} className="form">
              <label className="field">
                <span>房间名</span>
                <input
                  className="input"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="例如：今晚开局"
                />
              </label>
              <label className="field">
                <span>板子</span>
                <select
                  className="input"
                  value={boardId}
                  onChange={(e) => setBoardId(e.target.value)}
                >
                  {boards.map((board) => (
                    <option key={board.id} value={board.id}>
                      {board.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>人数上限</span>
                <input
                  className="input"
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(e.target.value)}
                  placeholder={
                    selectedBoard ? String(selectedBoard.playerCount) : ""
                  }
                />
              </label>
              {selectedBoard ? (
                <div className="muted">{selectedBoard.description}</div>
              ) : null}
              {error ? <div className="error">{error}</div> : null}
              <button className="btn primary" type="submit">
                创建房间
              </button>
            </form>
          )}
        </div>

        <div className="card">
          <h2 className="section-title">房间列表</h2>
          <div className="room-list">
            {rooms.length === 0 ? (
              <div className="muted">暂无房间</div>
            ) : (
              rooms.map((room) => (
                <div key={room.id} className="room-item">
                  <div>
                    <div className="room-name">{room.name}</div>
                    <div className="muted">
                      {room.players.length}/{room.maxPlayers} · {statusMap[room.status] || room.status}
                    </div>
                  </div>
                  <button
                    className="btn secondary"
                    onClick={() => router.push(`/rooms/${room.id}`)}
                  >
                    进入
                  </button>
                  {userRole === "admin" ? (
                    <button
                      className="btn ghost"
                      onClick={() => handleDeleteRoom(room.id)}
                    >
                      删除
                    </button>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
