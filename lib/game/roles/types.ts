import { GameState, RoleId } from "@/lib/types";

export type SeerResult = "good" | "wolf" | "neutral";

export type RoleDefinition = {
  id: RoleId;
  aiPrompt: string;
  canSeeWolfChat?: (game: GameState, playerId: string) => boolean;
  seerResult?: (game: GameState, playerId: string) => SeerResult;
};
