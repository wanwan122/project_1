"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";

type RoomView = {
  room: {
    id: string;
    name: string;
    status: string;
    maxPlayers: number;
  };
  phase: string;
  day: number;
  currentSpeakerId?: string;
  speakingMode?: "sheriff" | "random";
  speakingDirection?: "left" | "right";
  speakingStartId?: string;
  sheriffId?: string;
  sheriffExplosionCount?: number;
  sheriffElectionResume?: {
    phase: "sheriff_signup" | "sheriff_speech" | "sheriff_vote" | "sheriff_pk";
    candidates: string[];
    round: 1 | 2;
  };
  sheriffBadgeSwallowed?: boolean;
  chatHistory?: Array<{
    id: string;
    ts: number;
    text: string;
    speaker: string;
    playerId?: string;
    speakerType?: string;
  }>;
  wolfChatHistory?: Array<{
    id: string;
    ts: number;
    text: string;
    speaker: string;
    playerId?: string;
    speakerType?: string;
  }>;
  players: Array<{
    id: string;
    name: string;
    type: string;
    alive: boolean;
    seat: number;
    personaId?: string;
    model?: string;
  }>;
  self?: {
    playerId: string;
    role: string;
    roleName?: string;
    roleBaseName?: string;
    alive: boolean;
    canSeeWolfChat?: boolean;
    wolfTeammates?: Array<{ id: string; name: string; seat: number }>;
    revealRoles?: Array<{ id: string; seat: number; roleName: string }>;
    notes: string[];
    availableActions: Array<{
      type: string;
      label: string;
      required: boolean;
      targets?: Array<{ id: string; name: string }>;
      payload?: any;
    }>;
  };
};

type Persona = { id: string; name: string };
type ModelOption = { id: string; label: string; baseUrl?: string };

type RoleMeta = { id: string; name: string; camp: string };

type ChatItem = {
  id: string;
  ts: number;
  text: string;
  speaker: string;
  kind: "chat" | "system";
  playerId?: string;
};

type WolfChatItem = {
  id: string;
  ts: number;
  text: string;
  speaker: string;
  playerId?: string;
};

const PHASE_META: Record<string, { title: string; desc: string }> = {
  lobby: { title: "准备阶段", desc: "等待玩家加入或房主开始游戏" },
  night: { title: "夜晚行动", desc: "夜晚按顺序行动，注意可操作项提示" },
  day: { title: "白天发言", desc: "按顺序发言，发送即结束发言" },
  vote: { title: "放逐投票", desc: "选择要处刑的玩家" },
  sheriff_signup: { title: "警长竞选·报名", desc: "选择是否上警" },
  sheriff_speech: { title: "警长竞选·发言", desc: "上警玩家依次发言，发送即结束发言" },
  sheriff_vote: { title: "警长竞选·投票", desc: "全员投票产生警长" },
  sheriff_pk: { title: "警长竞选·PK", desc: "平票进入 PK，依次发言后再次投票" },
  sheriff_judge: { title: "警长裁决", desc: "警长对平票进行裁决" },
  sheriff_transfer: { title: "警徽移交", desc: "警长死亡，选择移交或撕毁警徽" },
  last_words: { title: "遗言", desc: "指定玩家发表遗言" },
  hunter: { title: "猎人开枪", desc: "猎人可选择带走目标或放弃" },
  end: { title: "游戏结束", desc: "查看本局胜负结果" },
};

export default function RoomDetailPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = String(params.id);
  const [view, setView] = useState<RoomView | null>(null);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [wolfMessages, setWolfMessages] = useState<WolfChatItem[]>([]);
  const [chatText, setChatText] = useState("");
  const [wolfChatText, setWolfChatText] = useState("");
  const [lastWordsText, setLastWordsText] = useState("");
  const [showRoles, setShowRoles] = useState(false);
  const [error, setError] = useState("");
  const [userRole, setUserRole] = useState<"admin" | "user" | null>(null);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [roles, setRoles] = useState<RoleMeta[]>([]);
  const [personaId, setPersonaId] = useState("");
  const [model, setModel] = useState("");
  const [targetSeats, setTargetSeats] = useState<Record<string, string>>({});
  const [witchHeal, setWitchHeal] = useState("false");
  const chatWindowRef = useRef<HTMLDivElement>(null);
  const wolfChatWindowRef = useRef<HTMLDivElement>(null);
  const [autoScrollChat, setAutoScrollChat] = useState(true);
  const [autoScrollWolf, setAutoScrollWolf] = useState(true);
  const isLobby = view?.room?.status === "lobby";
  const canSeeWolfChat = Boolean(view?.self?.canSeeWolfChat);
  const canWolfChat = canSeeWolfChat && view?.phase === "night";
  const isRoomFull = (view?.players?.length || 0) >= (view?.room?.maxPlayers || 0);

  const mergePublicMessages = useCallback((incoming: ChatItem[]) => {
    if (incoming.length === 0) return;
    setMessages((prev) => {
      const map = new Map<string, ChatItem>();
      prev.forEach((item) => map.set(item.id, item));
      incoming.forEach((item) => map.set(item.id, item));
      return Array.from(map.values()).sort((a, b) => a.ts - b.ts);
    });
  }, []);

  const mergeWolfMessages = useCallback((incoming: WolfChatItem[]) => {
    if (incoming.length === 0) return;
    setWolfMessages((prev) => {
      const map = new Map<string, WolfChatItem>();
      prev.forEach((item) => map.set(item.id, item));
      incoming.forEach((item) => map.set(item.id, item));
      return Array.from(map.values()).sort((a, b) => a.ts - b.ts);
    });
  }, []);

  const availableActions = view?.self?.availableActions || [];
  const visibleActions = availableActions.filter(
    (action) => action.type !== "chat" && action.type !== "wolf_chat"
  );
  const selfId = view?.self?.playerId;
  const canChat = availableActions.some((action) => action.type === "chat");
  const canLastWords = availableActions.some((action) => action.type === "last_words");
  const phaseMeta = view?.phase ? PHASE_META[view.phase] : null;
  const phaseTitle = phaseMeta?.title || (view?.phase ? `未知阶段：${view.phase}` : "阶段未知");
  const phaseDesc = phaseMeta?.desc || "当前阶段信息待补充";
  const currentSpeaker = view?.currentSpeakerId
    ? view?.players?.find((player) => player.id === view.currentSpeakerId)
    : null;
  const sheriffPlayer = view?.sheriffId
    ? view?.players?.find((player) => player.id === view.sheriffId)
    : null;
  const revealRoles = view?.self?.revealRoles || [];
  const isSpeechPhase = ["day", "sheriff_speech", "sheriff_pk"].includes(view?.phase || "");
  const showSpeakerInfo = isSpeechPhase && (view?.phase === "day" || !!view?.currentSpeakerId);
  const dayText = view
    ? view.phase === "lobby"
      ? "未开始"
      : `第 ${view.day || 0} 天`
    : "未开始";
  const chatHint =
    view?.speakingMode === "sheriff" &&
    !view?.speakingStartId &&
    !view?.speakingDirection
      ? "等待警长选择发言起点"
      : isSpeechPhase
        ? "当前不是你的发言轮次"
        : "当前无法发言";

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

  const loadRoom = async () => {
    const res = await fetch(`/api/rooms/${roomId}`);
    if (!res.ok) {
      setError(await res.text());
      return;
    }
    const data = await res.json();
    setView(data.view);
    mergePublicMessages(
      (data.view?.chatHistory || []).map((item: any) => ({
        id: item.id,
        ts: item.ts,
        text: item.text,
        speaker: item.speaker,
        playerId: item.playerId,
        kind: item.speakerType === "system" || item.playerId === "system" ? "system" : "chat",
      }))
    );
    mergeWolfMessages(
      (data.view?.wolfChatHistory || []).map((item: any) => ({
        id: item.id,
        ts: item.ts,
        text: item.text,
        speaker: item.speaker,
        playerId: item.playerId,
      }))
    );
  };

  const loadPersonas = async () => {
    const res = await fetch("/api/personas");
    if (!res.ok) return;
    const data = await res.json();
    setPersonas(data.personas || []);
    if (data.personas?.length && !personaId) {
      setPersonaId(data.personas[0].id);
    }
  };

  const loadRoles = async () => {
    const res = await fetch("/api/roles");
    if (!res.ok) return;
    const data = await res.json();
    setRoles(data.roles || []);
  };

  const loadModels = async () => {
    const res = await fetch("/api/models");
    if (!res.ok) return;
    const data = await res.json();
    if (!data?.ok) return;
    const options = Array.isArray(data.models) ? data.models : [];
    setModels(options);
    const hasCurrent = options.some((item: ModelOption) => item.id === model);
    if (!hasCurrent) {
      const fallbackId = data.defaultModelId || options[0]?.id || "";
      setModel(fallbackId);
    }
  };

  useEffect(() => {
    loadRoom();
    loadPersonas();
    loadRoles();
    loadModels();
  }, [roomId]);

  useEffect(() => {
    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      source = new EventSource(`/api/rooms/${roomId}/stream`);
      source.addEventListener("room_state", (event) => {
        const data = JSON.parse((event as MessageEvent).data);
        setView(data);
        mergePublicMessages(
          (data?.chatHistory || []).map((item: any) => ({
            id: item.id,
            ts: item.ts,
            text: item.text,
            speaker: item.speaker,
            playerId: item.playerId,
            kind: item.speakerType === "system" || item.playerId === "system" ? "system" : "chat",
          }))
        );
        mergeWolfMessages(
          (data?.wolfChatHistory || []).map((item: any) => ({
            id: item.id,
            ts: item.ts,
            text: item.text,
            speaker: item.speaker,
            playerId: item.playerId,
          }))
        );
      });
      source.addEventListener("chat", (event) => {
        const data = JSON.parse((event as MessageEvent).data);
        const kind =
          data.speakerType === "system" || data.playerId === "system" ? "system" : "chat";
        mergePublicMessages([
          {
            id: data.id,
            ts: data.ts,
            text: data.text,
            speaker: data.playerName,
            playerId: data.playerId,
            kind,
          },
        ]);
      });
      source.addEventListener("wolf_chat", (event) => {
        const data = JSON.parse((event as MessageEvent).data);
        mergeWolfMessages([
          {
            id: data.id,
            ts: data.ts,
            text: data.text,
            speaker: data.playerName,
            playerId: data.playerId,
          },
        ]);
      });
      source.addEventListener("system", (event) => {
        const data = JSON.parse((event as MessageEvent).data);
        mergePublicMessages([
          {
            id: `sys_${data.ts}`,
            ts: data.ts,
            text: data.text,
            speaker: "系统",
            kind: "system",
          },
        ]);
      });

      source.addEventListener("phase", (event) => {
        const data = JSON.parse((event as MessageEvent).data);
        setMessages((prev) => [
          ...prev,
          {
            id: `phase_${data.ts}`,
            ts: data.ts,
            text: `阶段变化：${data.phase}（第 ${data.day} 天）`,
            speaker: "系统",
            kind: "system",
          },
        ]);
      });

      source.onerror = () => {
        source?.close();
        source = null;
        if (reconnectTimer) return;
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          loadRoom();
          connect();
        }, 1500);
      };
    };

    connect();

    return () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      source?.close();
    };
  }, [roomId, mergePublicMessages, mergeWolfMessages]);

  useEffect(() => {
    if (!autoScrollChat) return;
    const el = chatWindowRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "auto" });
  }, [messages, autoScrollChat]);

  useEffect(() => {
    if (!autoScrollWolf) return;
    const el = wolfChatWindowRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "auto" });
  }, [wolfMessages, autoScrollWolf]);

  useEffect(() => {
    if (revealRoles.length === 0 && showRoles) {
      setShowRoles(false);
    }
  }, [revealRoles.length, showRoles]);

  const submitAction = async (type: string, payload?: any) => {
    setError("");
    const res = await fetch(`/api/rooms/${roomId}/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, payload }),
    });
    if (!res.ok) {
      setError(await res.text());
      return false;
    }
    return true;
  };

  const handleSendChat = async () => {
    if (!chatText.trim()) return;
    const text = chatText.trim();
    setChatText("");
    setAutoScrollChat(true);
    const ok = await submitAction("chat", { text });
    if (ok) {
      await loadRoom();
    }
  };

  const handleSendWolfChat = async () => {
    if (!canWolfChat) return;
    if (!wolfChatText.trim()) return;
    const text = wolfChatText.trim();
    setWolfChatText("");
    setAutoScrollWolf(true);
    const ok = await submitAction("wolf_chat", { text });
    if (ok) {
      await loadRoom();
    }
  };

  const handleSendLastWords = async () => {
    if (!lastWordsText.trim()) return;
    const text = lastWordsText.trim();
    setLastWordsText("");
    await submitAction("last_words", { text });
  };

  const handleJoin = async () => {
    try {
      setError("");
      const res = await fetch(`/api/rooms/${roomId}/join`, { method: "POST" });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      await loadRoom();
    } catch {
      setError("请求失败：服务不可用或网络异常");
    }
  };

  const handleAddAi = async () => {
    try {
      setError("");
      const res = await fetch(`/api/rooms/${roomId}/add-ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personaId, model }),
      });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      await loadRoom();
    } catch {
      setError("请求失败：服务不可用或网络异常");
    }
  };

  const handleFillAi = async () => {
    try {
      setError("");
      const res = await fetch(`/api/rooms/${roomId}/fill-ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      await loadRoom();
    } catch {
      setError("请求失败：服务不可用或网络异常");
    }
  };

  const handleStart = async () => {
    try {
      setError("");
      const res = await fetch(`/api/rooms/${roomId}/start`, { method: "POST" });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      await loadRoom();
    } catch {
      setError("请求失败：服务不可用或网络异常");
    }
  };

  const handleCloseRoom = async () => {
    if (!window.confirm("确认关闭该房间吗？关闭后无法继续本局。")) {
      return;
    }
    try {
      setError("");
      const res = await fetch(`/api/rooms/${roomId}/close`, { method: "POST" });
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      router.push("/rooms");
    } catch {
      setError("请求失败：服务不可用或网络异常");
    }
  };

  const roleMap = useMemo(() => {
    const map: Record<string, { name: string; camp: string }> = {};
    roles.forEach((role) => {
      map[role.id] = { name: role.name, camp: role.camp };
    });
    return map;
  }, [roles]);

  const personaMap = useMemo(() => {
    const map: Record<string, string> = {};
    personas.forEach((persona) => {
      map[persona.id] = persona.name;
    });
    return map;
  }, [personas]);

  const modelMap = useMemo(() => {
    const map: Record<string, string> = {};
    models.forEach((item) => {
      map[item.id] = item.label;
    });
    return map;
  }, [models]);

  const playersById = useMemo(() => {
    const map: Record<string, RoomView["players"][number]> = {};
    view?.players?.forEach((player) => {
      map[player.id] = player;
    });
    return map;
  }, [view?.players]);

  const playersBySeat = useMemo(() => {
    const map: Record<number, RoomView["players"][number]> = {};
    view?.players?.forEach((player) => {
      map[player.seat] = player;
    });
    return map;
  }, [view?.players]);

  const maxSeat = useMemo(() => {
    return view?.players?.reduce((max, player) => Math.max(max, player.seat), 0) ?? 0;
  }, [view?.players]);

  const selfCamp = view?.self?.role ? roleMap[view.self.role]?.camp : "";
  const getCampInfo = (playerId: string) => {
    if (!selfCamp) return "";
    if (view?.self?.playerId !== playerId) return "";
    return `（阵营：${selfCamp}）`;
  };
  const getPrivateDisplayName = useCallback(
    (player?: RoomView["players"][number]) => {
      if (!player) return "未知";
      if (player.type === "ai") {
        const persona = personaMap[player.personaId || ""] || player.personaId || "AI";
        const modelLabel = modelMap[player.model || ""] || player.model || "";
        return modelLabel ? `${persona} + ${modelLabel}` : persona;
      }
      return player.name;
    },
    [personaMap, modelMap]
  );
  const getPublicDisplayName = useCallback((player?: RoomView["players"][number]) => {
    if (!player) return "未知";
    return String(player.seat || "");
  }, []);
  const getSpeakerLabel = (playerId?: string, fallback?: string) => {
    if (!playerId) return fallback || "系统";
    const player = playersById[playerId];
    if (!player) return fallback || "未知";
    const seatText = player.seat ? `#${player.seat}` : "#?";
    return `${seatText} ${getPublicDisplayName(player) || ""}`.trim();
  };
  const getSeatLabel = (playerId: string, fallbackName: string) => {
    const player = playersById[playerId];
    const seatText = player?.seat ? `#${player.seat}` : "#?";
    const displayName = player ? getPublicDisplayName(player) : fallbackName;
    return `${seatText} ${displayName}${getCampInfo(playerId)}`;
  };
  const getSeatNameBySeat = (seat: number) => {
    if (!seat) return "";
    const player = playersBySeat[seat];
    const name = player ? getPublicDisplayName(player) : "未知";
    return `#${seat} ${name}`.trim();
  };
  const getCandidateLabelBySeat = (seat: number) => {
    const player = playersBySeat[seat];
    if (!player) return `#${seat} 未知`;
    return getSeatLabel(player.id, player.name);
  };

  const roleText = view?.self?.role
    ? (() => {
        const roleName = view.self.roleName || roleMap[view.self.role]?.name || view.self.role;
        const baseName = view.self.roleBaseName;
        if (baseName && baseName !== roleName) {
          return `你的身份：${roleName}（${baseName}）`;
        }
        return `你的身份：${roleName}`;
      })()
    : "";
  const wolfTeammatesText = useMemo(() => {
    if (!view?.self?.canSeeWolfChat) return "";
    const teammates = view?.self?.wolfTeammates || [];
    if (teammates.length === 0) return "狼队队友：无";
    const list = [...teammates]
      .sort((a, b) => a.seat - b.seat)
      .map((mate) => {
        const player = playersById[mate.id];
        const displayName = player ? getPrivateDisplayName(player) : mate.name;
        return `#${mate.seat} ${displayName}`;
      })
      .join("、");
    return `狼队队友：${list}`;
  }, [view?.self?.canSeeWolfChat, view?.self?.wolfTeammates, playersById, getPrivateDisplayName]);

  const speakingStartText = view?.speakingStartId
    ? getSeatLabel(
        view.speakingStartId,
        playersById[view.speakingStartId]?.name || "未知"
      )
    : "等待选择";
  const sheriffText = sheriffPlayer ? getSeatNameBySeat(sheriffPlayer.seat) : "无";
  const sheriffFlowText = useMemo(() => {
    if (!view) return "";
    if (view.sheriffBadgeSwallowed) {
      return "状态：双爆吞警徽（本局无警长）";
    }
    if (view.sheriffElectionResume) {
      const phaseLabel =
        PHASE_META[view.sheriffElectionResume.phase]?.title || view.sheriffElectionResume.phase;
      return `状态：竞选保留，次日从「${phaseLabel}」恢复`;
    }
    if ((view.sheriffExplosionCount || 0) > 0) {
      return `状态：已发生 ${view.sheriffExplosionCount} 次竞选阶段自爆`;
    }
    return "";
  }, [view]);

  const renderAction = (action: any) => {
    const actionKey = `${action.type}:${action.label || "action"}`;
    if (action.type === "chat" || action.type === "wolf_chat") return null;

    if (action.type === "sheriff_direction") {
      const sheriffSeat = sheriffPlayer?.seat;
      if (!sheriffSeat || maxSeat === 0) {
        return (
          <div key="sheriff_direction" className="muted">
            暂无可选座位
          </div>
        );
      }
      const leftSeat = sheriffSeat - 1 >= 1 ? sheriffSeat - 1 : maxSeat;
      const rightSeat = sheriffSeat + 1 <= maxSeat ? sheriffSeat + 1 : 1;
      const candidates = [
        { seat: leftSeat, label: "左邻" },
        { seat: rightSeat, label: "右邻" },
      ].filter(
        (candidate, index, list) =>
          list.findIndex((item) => item.seat === candidate.seat) === index
      );
      const value = targetSeats[action.type] || String(candidates[0].seat);
      return (
        <div key="sheriff_direction" className="action-line">
          <select
            className="input"
            value={value}
            onChange={(e) =>
              setTargetSeats((prev) => ({ ...prev, [action.type]: e.target.value }))
            }
          >
            {candidates.map((candidate) => (
              <option key={candidate.seat} value={String(candidate.seat)}>
                {getCandidateLabelBySeat(candidate.seat)}（{candidate.label}）
              </option>
            ))}
          </select>
          <button
            className="btn primary"
            onClick={() => {
              const seat = Number(value);
              if (!Number.isFinite(seat)) return;
              submitAction("sheriff_direction", { targets: [seat] });
            }}
          >
            确认
          </button>
        </div>
      );
    }

    if (action.type === "self_destruct") {
      if (action.targets && action.targets.length > 0) {
        const options = action.targets
          .map((target: any) => {
            const player = playersById[target.id];
            if (!player) return null;
            return {
              seat: player.seat,
              label: getSeatLabel(target.id, target.name),
            };
          })
          .filter(Boolean) as Array<{ seat: number; label: string }>;
        if (options.length === 0) return null;
        const value = targetSeats[actionKey] || String(options[0].seat);
        return (
          <div key={actionKey} className="action-line">
            <select
              className="input"
              value={value}
              onChange={(e) =>
                setTargetSeats((prev) => ({ ...prev, [actionKey]: e.target.value }))
              }
            >
              {options.map((option) => (
                <option key={option.seat} value={String(option.seat)}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              className="btn secondary"
              onClick={() => {
                const seat = Number(value);
                if (!Number.isFinite(seat)) return;
                submitAction("self_destruct", { targets: [seat] });
              }}
            >
              {action.label || "自爆带人"}
            </button>
          </div>
        );
      }
      return (
        <button
          key={actionKey}
          className="btn secondary"
          onClick={() => submitAction("self_destruct")}
        >
          {action.label || "自爆"}
        </button>
      );
    }

    if (action.type === "sheriff_signup") {
      const joinValue =
        typeof action.payload?.join === "boolean"
          ? action.payload.join
          : action.label?.includes("不上警")
            ? false
            : true;
      return (
        <button
          key={action.type + action.label}
          className="btn secondary"
          onClick={() => submitAction("sheriff_signup", { value: joinValue })}
        >
          {action.label}
        </button>
      );
    }

    if (action.type === "sheriff_withdraw") {
      return (
        <button
          key={action.type}
          className="btn secondary"
          onClick={() => submitAction("sheriff_withdraw")}
        >
          {action.label || "退水"}
        </button>
      );
    }

    if (action.type === "last_words") {
      return (
        <div key="last_words" className="action-line">
          <input
            className="input"
            value={lastWordsText}
            onChange={(e) => setLastWordsText(e.target.value)}
            placeholder="输入遗言"
          />
          <button className="btn primary" onClick={handleSendLastWords}>
            发送遗言
          </button>
        </div>
      );
    }

    if (action.type === "witch_heal") {
      return (
        <div key="witch_heal" className="action-line">
          <select
            className="input"
            value={witchHeal}
            onChange={(e) => setWitchHeal(e.target.value)}
          >
            <option value="true">使用解药</option>
            <option value="false">不使用解药</option>
          </select>
          <button
            className="btn primary"
            onClick={() => submitAction("witch_heal", { value: witchHeal === "true" })}
          >
            确认
          </button>
        </div>
      );
    }

    if (action.targets && action.targets.length > 0) {
      const options = action.targets
        .map((target: any) => {
          const player = playersById[target.id];
          if (!player) return null;
          return {
            seat: player.seat,
            label: getSeatLabel(target.id, target.name),
          };
        })
        .filter(Boolean) as Array<{ seat: number; label: string }>;
      if (options.length === 0) return null;
      const value = targetSeats[actionKey] || String(options[0].seat);
      return (
        <div key={actionKey} className="action-line">
          <select
            className="input"
            value={value}
            onChange={(e) =>
              setTargetSeats((prev) => ({ ...prev, [actionKey]: e.target.value }))
            }
          >
            {options.map((option) => (
              <option key={option.seat} value={String(option.seat)}>
                {option.label}
              </option>
            ))}
          </select>
          <button
            className="btn primary"
            onClick={() => {
              const seat = Number(value);
              if (!Number.isFinite(seat)) return;
              submitAction(action.type, { targets: [seat] });
            }}
          >
            确认
          </button>
        </div>
      );
    }

    if (action.payload) {
      return (
        <button
          key={actionKey}
          className="btn secondary"
          onClick={() => {
            if (typeof action.payload?.destroy === "boolean") {
              submitAction(action.type, { value: action.payload.destroy });
              return;
            }
            submitAction(action.type, action.payload);
          }}
        >
          {action.label}
        </button>
      );
    }

    if (action.type === "skip") {
      return (
        <button
          key={action.label || "skip"}
          className="btn secondary"
          onClick={() => submitAction("skip")}
        >
          {action.label || "跳过"}
        </button>
      );
    }

    return null;
  };

  const selfNotes = useMemo(() => view?.self?.notes || [], [view]);

  return (
    <div className="page">
      <div className="topbar">
        <div className="hero-title">房间：{view?.room?.name || "..."}</div>
        <div className="topbar-actions">
          {userRole === "admin" && view?.room?.status !== "ended" ? (
            <button className="btn secondary" onClick={handleCloseRoom}>
              关闭房间
            </button>
          ) : null}
          <button className="btn ghost" onClick={() => router.push("/rooms")}
          >返回大厅</button>
        </div>
      </div>

      {error ? <div className="error">{error}</div> : null}

      <div className="phase-banner">
        <div className="phase-header">
          <div className="phase-title">{phaseTitle}</div>
          <div className="phase-day">{dayText}</div>
        </div>
        <div className="phase-desc">{phaseDesc}</div>
        {sheriffFlowText ? <div className="phase-desc">{sheriffFlowText}</div> : null}
        {showSpeakerInfo ? (
          <div className="phase-extra">
            <div className="phase-label">当前发言</div>
            <div className="phase-info">
              {currentSpeaker ? getSeatNameBySeat(currentSpeaker.seat) : "待确定"}
            </div>
            {view?.phase === "day" ? (
              <div className="phase-info">
                {view?.speakingMode === "sheriff" ? (
                  view?.speakingStartId ? (
                    <>警长指定起点：{speakingStartText}</>
                  ) : view?.speakingDirection ? (
                    <>警长选择方向：从{view.speakingDirection === "left" ? "左" : "右"}开始</>
                  ) : (
                    <>警长指定起点：等待选择</>
                  )
                ) : view?.speakingMode === "random" ? (
                  <>系统随机发言顺序</>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="phase-extra">
          <div className="phase-label">可操作项</div>
          {availableActions.length === 0 ? (
            <div className="hint-text">当前无可操作项</div>
          ) : (
            <div className="action-hints">
              {availableActions.map((action, index) => (
                <span key={`${action.type}_${action.label || "action"}_${index}`} className="action-tag">
                  {action.label || action.type}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="room-layout">
        <div className="card">
          <div className="section-title">房间信息</div>
          <div className="muted">阶段：{phaseTitle} · {dayText}</div>
          <div className="muted">警长：{sheriffText}</div>
          {sheriffFlowText ? <div className="muted">{sheriffFlowText}</div> : null}
          <div className="muted">{roleText}</div>
          {revealRoles.length > 0 ? (
            <div className="action-group">
              <button
                className="btn secondary"
                onClick={() => setShowRoles((prev) => !prev)}
              >
                {showRoles ? "隐藏身份" : "查看身份"}
              </button>
            </div>
          ) : null}
          {showRoles && revealRoles.length > 0 ? (
            <div className="card nested">
              <div className="section-title">身份列表</div>
              {revealRoles.map((role) => (
                <div key={role.id} className="muted">
                  #{role.seat} {role.roleName}
                </div>
              ))}
            </div>
          ) : null}
          {wolfTeammatesText ? <div className="muted">{wolfTeammatesText}</div> : null}
          {isLobby ? (
            userRole === "admin" ? (
              <div className="action-group">
                <button className="btn secondary" onClick={handleJoin}>
                  加入房间
                </button>
                <button className="btn secondary" onClick={handleStart}>
                  开始游戏
                </button>
              </div>
            ) : (
              <button className="btn secondary" onClick={handleJoin}>
                加入房间
              </button>
            )
          ) : (
            <div className="muted">
              {view?.room?.status === "ended"
                ? "房间已关闭。"
                : "游戏已开始，无法加入或开始。"}
            </div>
          )}

          {userRole === "admin" ? (
            <div className="card nested">
              <div className="section-title">添加 AI</div>
              <label className="field">
                <span>人格</span>
                <select
                  className="input"
                  value={personaId}
                  onChange={(e) => setPersonaId(e.target.value)}
                >
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>模型</span>
                <select
                  className="input"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                >
                  {models.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}（{item.id}）
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn primary" onClick={handleAddAi} disabled={!isLobby}>
                添加 AI
              </button>
              <button
                className="btn secondary"
                onClick={handleFillAi}
                disabled={!isLobby || isRoomFull}
              >
                一键补满房间
              </button>
            </div>
          ) : null}

          <div className="section-title">玩家列表</div>
          <div className="player-list">
            {view?.players?.map((player) => {
              const isCurrentSpeaker = view?.currentSpeakerId === player.id;
              const playerClassName = [
                "player",
                player.alive ? "" : "dead",
                isCurrentSpeaker ? "current" : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <div key={player.id} className={playerClassName}>
                  <span>#{player.seat}</span>
                  <span>{getPublicDisplayName(player)}</span>
                  <span className="muted">{player.type === "ai" ? "AI" : "玩家"}</span>
                  <span className="muted">
                    {player.type === "ai"
                      ? `${personaMap[player.personaId || ""] || player.personaId || "未设置人格"} + ${
                          modelMap[player.model || ""] || player.model || "未设置模型"
                        }`
                      : `名称：${player.name}`}
                  </span>
                  {view?.sheriffId === player.id ? (
                    <span className="tag sheriff">警长</span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        <div className="card chat-card">
          <div className="section-title">聊天记录</div>
          <div
            className="chat-window"
            ref={chatWindowRef}
            onScroll={() => {
              const el = chatWindowRef.current;
              if (!el) return;
              const threshold = 80;
              const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
              setAutoScrollChat(atBottom);
            }}
          >
            {messages.map((msg) => (
              <div key={msg.id} className={`chat-line ${msg.kind}`}>
                <span className="chat-speaker">
                  {msg.kind === "system" ? "系统" : getSpeakerLabel(msg.playerId, msg.speaker)}
                </span>
                <span className="chat-text">{msg.text}</span>
              </div>
            ))}
          </div>
          {canChat ? (
            <div className="chat-input">
              <input
                className="input"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="输入你的发言"
              />
              <button className="btn primary" onClick={handleSendChat}>
                发送
              </button>
            </div>
          ) : (
            <div className="hint-text">{chatHint}</div>
          )}
        </div>

        {canSeeWolfChat ? (
          <div className="card chat-card">
            <div className="section-title">狼队私聊</div>
            <div
              className="chat-window"
              ref={wolfChatWindowRef}
              onScroll={() => {
                const el = wolfChatWindowRef.current;
                if (!el) return;
                const threshold = 80;
                const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
                setAutoScrollWolf(atBottom);
              }}
            >
              {wolfMessages.map((msg) => (
                <div key={msg.id} className="chat-line">
                  <span className="chat-speaker">{getSpeakerLabel(msg.playerId, msg.speaker)}</span>
                  <span className="chat-text">{msg.text}</span>
                </div>
              ))}
            </div>
            {canWolfChat ? (
              <div className="chat-input">
                <input
                  className="input"
                  value={wolfChatText}
                  onChange={(e) => setWolfChatText(e.target.value)}
                  placeholder="输入狼队私聊"
                />
                <button className="btn primary" onClick={handleSendWolfChat}>
                  发送
                </button>
              </div>
            ) : (
              <div className="hint-text">当前非夜晚，狼队私聊已关闭</div>
            )}
          </div>
        ) : null}

        <div className="card">
          <div className="section-title">我的操作</div>
          {visibleActions.length === 0 ? (
            <div className="muted">暂无可用操作</div>
          ) : (
            <div className="action-group">
              {visibleActions.map((action) => renderAction(action))}
            </div>
          )}
          {canLastWords ? (
            <div className="muted">请在遗言输入框中提交遗言。</div>
          ) : view?.phase === "last_words" ? (
            <div className="hint-text">当前无需发表遗言</div>
          ) : null}
          {selfNotes.length > 0 ? (
            <div className="notes">
              <div className="section-title">线索笔记</div>
              {selfNotes.map((note, index) => (
                <div key={index} className="note-line">
                  {note}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
