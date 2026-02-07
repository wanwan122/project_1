import { RoleId } from "@/lib/types";
import { RoleDefinition } from "./types";
import { roleDefinition as villager } from "./villager";
import { roleDefinition as werewolf } from "./werewolf";
import { roleDefinition as wolfKing } from "./wolf_king";
import { roleDefinition as seer } from "./seer";
import { roleDefinition as witch } from "./witch";
import { roleDefinition as guard } from "./guard";
import { roleDefinition as hunter } from "./hunter";
import { roleDefinition as knight } from "./knight";
import { roleDefinition as wildChild } from "./wild_child";
import { roleDefinition as miracleMerchant } from "./miracle_merchant";
import { roleDefinition as idiot } from "./idiot";
import { roleDefinition as mechanicalWolf } from "./mechanical_wolf";
import { roleDefinition as psychic } from "./psychic";
import { roleDefinition as gargoyle } from "./gargoyle";
import { roleDefinition as gravekeeper } from "./gravekeeper";
import { roleDefinition as awakenedHiddenWolf } from "./awakened_hidden_wolf";
import { roleDefinition as mirrorGirl } from "./mirror_girl";
import { roleDefinition as mask } from "./mask";
import { roleDefinition as dancer } from "./dancer";
import { roleDefinition as wolfBeauty } from "./wolf_beauty";

const ROLE_DEFINITIONS = new Map<RoleId, RoleDefinition>([
  [villager.id, villager],
  [werewolf.id, werewolf],
  [wolfKing.id, wolfKing],
  [seer.id, seer],
  [witch.id, witch],
  [guard.id, guard],
  [hunter.id, hunter],
  [knight.id, knight],
  [wildChild.id, wildChild],
  [miracleMerchant.id, miracleMerchant],
  [idiot.id, idiot],
  [mechanicalWolf.id, mechanicalWolf],
  [psychic.id, psychic],
  [gargoyle.id, gargoyle],
  [gravekeeper.id, gravekeeper],
  [awakenedHiddenWolf.id, awakenedHiddenWolf],
  [mirrorGirl.id, mirrorGirl],
  [mask.id, mask],
  [dancer.id, dancer],
  [wolfBeauty.id, wolfBeauty],
]);

export function getRoleDefinition(roleId: RoleId): RoleDefinition | null {
  return ROLE_DEFINITIONS.get(roleId) || null;
}
