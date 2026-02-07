import { RoleId } from "./types";

export type Board = {
  id: string;
  name: string;
  description: string;
  playerCount: number;
  roles: RoleId[];
};

const BOARDS: Board[] = [
  {
    id: "wolf_king_12",
    name: "白狼王守卫 12 人",
    description: "3 狼 + 白狼王 + 预言家 + 女巫 + 守卫 + 猎人 + 4 平民",
    playerCount: 12,
    roles: [
      "werewolf",
      "werewolf",
      "werewolf",
      "wolf_king",
      "seer",
      "witch",
      "guard",
      "hunter",
      "villager",
      "villager",
      "villager",
      "villager",
    ],
  },
  {
    id: "knight_12",
    name: "骑士 12 人",
    description: "3 狼 + 狼美人 + 骑士 + 守卫 + 预言家 + 女巫 + 4 平民",
    playerCount: 12,
    roles: [
      "werewolf",
      "werewolf",
      "werewolf",
      "wolf_beauty",
      "knight",
      "guard",
      "seer",
      "witch",
      "villager",
      "villager",
      "villager",
      "villager",
    ],
  },
  {
    id: "wild_child_12",
    name: "野孩子（混血儿）12 人",
    description: "4 狼 + 野孩子（混血儿） + 预言家 + 女巫 + 守卫 + 猎人 + 3 平民",
    playerCount: 12,
    roles: [
      "werewolf",
      "werewolf",
      "werewolf",
      "werewolf",
      "wild_child",
      "seer",
      "witch",
      "guard",
      "hunter",
      "villager",
      "villager",
      "villager",
    ],
  },
  {
    id: "miracle_merchant_12",
    name: "奇迹商人 12 人",
    description: "3 狼 + 白狼王 + 预言家 + 女巫 + 守卫 + 奇迹商人 + 4 平民",
    playerCount: 12,
    roles: [
      "werewolf",
      "werewolf",
      "werewolf",
      "wolf_king",
      "seer",
      "witch",
      "guard",
      "miracle_merchant",
      "villager",
      "villager",
      "villager",
      "villager",
    ],
  },
  {
    id: "mechanical_wolf_12",
    name: "通灵师与机械狼 12 人",
    description: "3 狼 + 机械狼 + 通灵师 + 女巫 + 猎人 + 守卫 + 4 平民",
    playerCount: 12,
    roles: [
      "werewolf",
      "werewolf",
      "werewolf",
      "mechanical_wolf",
      "psychic",
      "witch",
      "hunter",
      "guard",
      "villager",
      "villager",
      "villager",
      "villager",
    ],
  },
  {
    id: "gravekeeper_12",
    name: "石像鬼守墓人 12 人",
    description: "3 狼 + 石像鬼 + 预言家 + 女巫 + 猎人 + 守墓人 + 4 平民",
    playerCount: 12,
    roles: [
      "werewolf",
      "werewolf",
      "werewolf",
      "gargoyle",
      "seer",
      "witch",
      "hunter",
      "gravekeeper",
      "villager",
      "villager",
      "villager",
      "villager",
    ],
  },
  {
    id: "mirror_maze_12",
    name: "镜隐迷踪 12 人",
    description: "觉醒隐狼 + 3 狼 + 魔镜少女 + 女巫 + 猎人 + 守卫 + 4 平民",
    playerCount: 12,
    roles: [
      "awakened_hidden_wolf",
      "werewolf",
      "werewolf",
      "werewolf",
      "mirror_girl",
      "witch",
      "hunter",
      "guard",
      "villager",
      "villager",
      "villager",
      "villager",
    ],
  },
  {
    id: "masquerade_12",
    name: "假面舞会 12 人",
    description: "假面 + 3 狼 + 舞者 + 预言家 + 白痴 + 女巫 + 4 平民",
    playerCount: 12,
    roles: [
      "mask",
      "werewolf",
      "werewolf",
      "werewolf",
      "dancer",
      "seer",
      "idiot",
      "witch",
      "villager",
      "villager",
      "villager",
      "villager",
    ],
  },
];

export function listBoards(): Board[] {
  return BOARDS;
}

export function getBoard(boardId: string): Board | undefined {
  return BOARDS.find((board) => board.id === boardId);
}
