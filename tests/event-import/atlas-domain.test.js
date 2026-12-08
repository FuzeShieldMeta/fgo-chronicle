import { describe, expect, it } from "vitest";

import {
  ATLAS_MANA_PRISM_ITEM_ID,
  ATLAS_PERMANENT_QUEST_WARS,
  ATLAS_TRACKED_REWARD_ITEMS,
  findAtlasPermanentQuestWar,
} from "../../scripts/lib/atlas-domain.mjs";

describe("Atlas source contracts", () => {
  it("keeps the tracked reward catalogue in one source of truth", () => {
    expect([...ATLAS_TRACKED_REWARD_ITEMS]).toEqual([
      [2, "SAINT_QUARTZ"],
      [6, "SAINT_QUARTZ"],
      [11, "SAINT_QUARTZ_FRAGMENT"],
      [16, "SAINT_QUARTZ_FRAGMENT"],
      [4001, "SUMMON_TICKET"],
      [6999, "CRYSTALLIZED_LORE"],
      [7999, "HOLY_GRAIL"],
    ]);
    expect(ATLAS_MANA_PRISM_ITEM_ID).toBe(3);
  });

  it("verifies permanent quest hubs by both ID and source identity", () => {
    const contract = ATLAS_PERMANENT_QUEST_WARS.RANK_UP;
    expect(
      findAtlasPermanentQuestWar(
        [
          {
            id: contract.id,
            name: contract.originalName,
            originalName: contract.originalName,
          },
        ],
        "RANK_UP",
      ),
    ).toMatchObject({ war: { id: 1001 }, issue: null });
  });
});
