import { describe, expect, it } from "vitest";
import {
  parseOfficialMissionRows,
  missionSignature,
} from "~/server/services/global-mission-periods";
import { officialMissionDates } from "~/server/services/global-mission-date-plan";
import type { ChapterMissionProof } from "~/server/services/global-chapter-mission-identity";

const url = "https://webview.fate-go.us/2026/example/";
const chapter =
  "Ordeal Call III: Bellum Novae Humanitatis, Archetype Inception";
const label = (count: number) =>
  `[Ordeal Call III (Part 1) Clear Support] Complete ${count} Main Quest Progress Node in Part 1, Part 2, "Ordeal Call Prologue" or "Ordeal Call III" (up to Part 1)`;
const period =
  "Mission Period:<br>2026-07-29 01:00 - 08-04 20:59 PDT<br>Rewards Claimable Period:<br>2026-07-29 01:00 - 08-11 20:59 PDT";
const body = `<div class="article"><table><tr><th>Mission</th><th>Mission Rewards</th><th>Period</th></tr><tr><td>${label(1)}</td><td>Saint Quartz x1</td><td rowspan="2">${period}</td></tr><tr><td>${label(2)}</td><td>Saint Quartz x1<br>Crystallized Lore x1</td></tr></table></div>`;

describe("official mission periods", () => {
  const table = `<table><tr><th>Mission</th><th>Mission Rewards</th><th>Reward Details</th></tr><tr><td>[Lostbelt No.4 Clear Support Campaign] Clear "Section 19" of "Lostbelt No.4"</td><td><img src="quartz.png"></td><td>Saint Quartz x3</td></tr><tr><td>[Lostbelt No.4 Clear Support Campaign] Complete "Lostbelt No.4"</td><td></td><td>Crystallized Lore x1</td></tr></table>`;
  const external = `<p>Mission Period:<br>2026-09-01 02:00 - 09-30 20:59 PDT (GMT -7)<br>Rewards Claimable Period:<br>2026-09-01 02:00 - 10-07 20:59 PDT (GMT -7)</p>`;
  it("reads a labelled period above the next table and readable reward details", () => {
    const rows = parseOfficialMissionRows(
      `<div class="article">${external}<p>Missions Added:</p>${table}${table}</div>`,
      url,
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.endsAt)).toEqual(
      Array(2).fill("2026-10-01T03:59:00.000Z"),
    );
    expect(rows[0]!.rewards).toEqual([{ itemType: "SAINT_QUARTZ", amount: 3 }]);
  });
  it("does not borrow general periods or carry a deadline across section boundaries", () => {
    for (const before of [
      external.replace("Mission Period:", "Campaign Period:"),
      external.replace("Mission Period:", "Rewards Claimable Period:"),
      `${external}<h2>Another section</h2>`,
      `${external}${external}`,
      `${external}<p>Quest Period: different dates</p>`,
    ])
      expect(
        parseOfficialMissionRows(
          `<div class="article">${before}${table}</div>`,
          url,
        ),
      ).toEqual([]);
    // An explicit but malformed table Period cannot fall back to the outer one.
    expect(
      parseOfficialMissionRows(
        `<div class="article">${external}${body}</div>`,
        url,
      ),
    ).toHaveLength(2);
    expect(
      parseOfficialMissionRows(
        `<div class="article">${external}${body.replaceAll("Mission Period:", "Claim Period:")}</div>`,
        url,
      ),
    ).toEqual([]);
  });
  it("matches section objectives without a part, retaining chapter and node identity", () => {
    const name = "Lostbelt No.4: Yuga Kshetra";
    const scope = "[Lostbelt No.4 Clear Support Campaign] ";
    expect(missionSignature(`${scope}Clear Section 19`, name)).toBe(
      "chapter:lostbelt no 4:section:19",
    );
    expect(
      missionSignature(
        `${scope}Clear \"Section 19\" of \"Lostbelt No.4\"`,
        name,
      ),
    ).toBe("chapter:lostbelt no 4:section:19");
    expect(
      missionSignature(`${scope}Clear Section 19 Progress Node 2`, name),
    ).toBe("chapter:lostbelt no 4:section:19:node:2");
    expect(missionSignature(`${scope}Complete Lostbelt No.4`, name)).toBe(
      "chapter:lostbelt no 4:chapter-clear",
    );
    for (const objective of [
      "Clear Section 19 of Lostbelt No.5",
      "Clear Section 0",
      "Clear Section 19 Progress Node 0",
      "Clear Section 19 without support",
      "Clear Section 19 Part 2",
    ])
      expect(missionSignature(scope + objective, name)).toBeNull();
    expect(
      missionSignature(`${scope}Clear Section 19`, "Lostbelt No.5: Atlantis"),
    ).toBeNull();
  });
  it("carries only explicit rowspans and ignores the claim deadline", () => {
    const rows = parseOfficialMissionRows(body, url);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.endsAt)).toEqual(
      Array(2).fill("2026-08-05T03:59:00.000Z"),
    );
    expect(rows[1]!.rewards).toHaveLength(2);
    expect(
      parseOfficialMissionRows(body.replace(' rowspan="2"', ""), url),
    ).toHaveLength(1);
  });
  it("rejects missing labels, invalid dates and oversized rowspans", () => {
    expect(
      parseOfficialMissionRows(
        body.replaceAll("Mission Period:", "Rewards Claimable Period:"),
        url,
      ),
    ).toEqual([]);
    expect(
      parseOfficialMissionRows(body.replaceAll("08-04", "02-30"), url),
    ).toEqual([]);
    expect(
      parseOfficialMissionRows(
        body.replace('rowspan="2"', 'rowspan="999999"'),
        url,
      ),
    ).toEqual([]);
  });
  it("matches source wording without weakening chapter or part identity", () => {
    expect(missionSignature(label(1), chapter)).toBe(
      "part:1:main-quest-progress:1",
    );
    expect(
      missionSignature(
        "【Ordeal Call 3 (Part I) Participation Support】Clear 1 Arrow of any Main Quests in Arc 1/Arc 2/Ordeal Call Prologue/Archetype Inception",
        chapter,
      ),
    ).toBe("part:1:main-quest-progress:1");
    expect(
      missionSignature(label(1).replaceAll("III", "IV"), chapter),
    ).toBeNull();
    expect(
      missionSignature(label(1).replace("Part 2,", "Part 9,"), chapter),
    ).toBeNull();
    expect(
      missionSignature(
        "[Ordeal Call III (Part 1) Clear Support] Clear Archetype Inception Part II Main Quest",
        chapter,
      ),
    ).toBeNull();
  });
});

describe("locked mission date plan", () => {
  const official = parseOfficialMissionRows(body, url)[0]!;
  const evidence = {
    sourceKey: "fandom:JP:page:1:mission:saint_quartz",
    itemType: "SAINT_QUARTZ",
    amount: 1,
    eligibility: label(1),
  };
  const proof = {
    missions: [
      {
        signature: "part:1:main-quest-progress:1",
        official,
        rewards: [evidence],
      },
    ],
  } as ChapterMissionProof;
  const reward = {
    ...evidence,
    id: "reward",
    protectedDate: false,
    sourceType: "MASTER_MISSION",
  };
  it("sets the completion deadline, preserves owned dates, and rejects stale records", () => {
    expect(
      officialMissionDates(proof, [reward]).get("reward")?.toISOString(),
    ).toBe(official.endsAt);
    expect(
      officialMissionDates(proof, [{ ...reward, protectedDate: true }]).size,
    ).toBe(0);
    for (const rows of [
      [],
      [reward, reward],
      [{ ...reward, amount: 2 }],
      [{ ...reward, eligibility: "Different mission" }],
      [{ ...reward, sourceType: "LOGIN" }],
    ])
      expect(() => officialMissionDates(proof, rows)).toThrow();
  });
});
