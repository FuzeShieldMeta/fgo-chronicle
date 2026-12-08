import { describe, expect, it } from "vitest";
import {
  calculateOfficialFamilyDates,
  type FamilyDateMember,
  type FamilyRewardDate,
} from "~/server/services/official-family-dates";
const date = (day: number) => new Date(Date.UTC(2026, 9, day));
function member(
  id: string,
  start: number,
  kind: FamilyDateMember["kind"] = "EVENT",
): FamilyDateMember {
  return {
    id,
    kind,
    startsAt: date(start),
    endsAt: date(start + 10),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    confirmation: { startsAt: "PROJECTED", endsAt: "PROJECTED" },
    revision: "1",
  };
}
function reward(
  id: string,
  eventId = "anchor",
  behaviour: FamilyRewardDate["behaviour"] = "EVENT_RELATIVE",
): FamilyRewardDate {
  return {
    id,
    eventId,
    expectedAt: date(15),
    behaviour,
    ownedDate: false,
    revision: "1",
  };
}
const run = (
  members: FamilyDateMember[],
  rewards: FamilyRewardDate[] = [],
  start: Date | null = date(13),
  end: Date | null = null,
) =>
  calculateOfficialFamilyDates({
    anchorEventId: "anchor",
    confirmedStartsAt: start,
    confirmedEndsAt: end,
    members,
    rewards,
  });
describe("official family date calculation", () => {
  it("resolves end-bound rewards from the corrected end rather than the start offset", () => {
    const endReward = { ...reward("end"), dateBasis: "EVENT_END" as const };
    expect(
      run([member("anchor", 10)], [endReward], date(13), date(28)).rewards[0]!
        .expectedAt,
    ).toEqual(date(28));
    expect(
      run([member("anchor", 10)], [endReward], date(10), date(28)).rewards[0]!
        .expectedAt,
    ).toEqual(date(28));
    expect(
      run(
        [member("anchor", 10)],
        [{ ...endReward, ownedDate: true }],
        date(13),
        date(28),
      ).rewards[0]!.expectedAt,
    ).toEqual(date(15));
  });
  it("uses each reward's associated event and preserves independent dates", () => {
    const plan = run(
      [member("anchor", 10), member("other", 12)],
      [
        { ...reward("end", "other"), dateBasis: "EVENT_END" },
        { ...reward("fixed"), dateBasis: "ABSOLUTE" },
        { ...reward("login"), dateBasis: "START_RELATIVE" },
      ],
      date(13),
      date(28),
    );
    expect(plan.rewards.find((r) => r.id === "end")!.expectedAt).toEqual(
      date(25),
    );
    expect(plan.rewards.find((r) => r.id === "fixed")!.expectedAt).toEqual(
      date(15),
    );
    expect(plan.rewards.find((r) => r.id === "login")!.expectedAt).toEqual(
      date(18),
    );
  });
  it("preserves and counts end-bound rewards whose event has no end", () => {
    const anchor = {
      ...member("anchor", 10),
      endsAt: null,
      endsAtPrecision: null,
      confirmation: { startsAt: "PROJECTED" as const, endsAt: null },
    };
    const plan = run([anchor], [{ ...reward("end"), dateBasis: "EVENT_END" }]);
    expect(plan.rewards[0]!.expectedAt).toEqual(date(15));
    expect(plan.unresolvedRewardDates).toBe(1);
  });
  it("anchors on the matched event rather than the earliest member", () => {
    const plan = run([
      member("earlier", 5),
      member("anchor", 10),
      member("banner", 7, "BANNER"),
    ]);
    expect(plan.offsetMs).toBe(3 * 86400000);
    expect(
      plan.members.find((m) => m.id === "earlier")!.after.startsAt,
    ).toEqual(date(8));
    expect(plan.members.find((m) => m.id === "banner")!.after.startsAt).toEqual(
      date(10),
    );
    expect(
      plan.members.find((m) => m.id === "anchor")!.after.confirmation.startsAt,
    ).toBe("OFFICIAL");
    expect(
      plan.members.find((m) => m.id === "earlier")!.after.confirmation.startsAt,
    ).toBe("PROJECTED");
  });
  it("supports negative offsets and curator dates", () => {
    const anchor = {
      ...member("anchor", 20),
      confirmation: { startsAt: "CURATED", endsAt: "CURATED" } as const,
    };
    const plan = run([anchor, member("other", 25)]);
    expect(plan.members.find((m) => m.id === "other")!.after.startsAt).toEqual(
      date(18),
    );
  });
  it("keeps independently confirmed boundaries fixed", () => {
    const fixed = {
      ...member("fixed", 15),
      confirmation: { startsAt: "OFFICIAL", endsAt: "OFFICIAL" } as const,
    };
    const partial = {
      ...member("partial", 15),
      confirmation: { startsAt: "OFFICIAL", endsAt: "PROJECTED" } as const,
    };
    const plan = run(
      [member("anchor", 10), fixed, partial],
      [reward("fixed-reward", "fixed")],
    );
    expect(plan.members.find((m) => m.id === "fixed")!.after.startsAt).toEqual(
      date(15),
    );
    expect(plan.members.find((m) => m.id === "fixed")!.after.endsAt).toEqual(
      date(25),
    );
    expect(plan.members.find((m) => m.id === "partial")!.after.endsAt).toEqual(
      date(28),
    );
    expect(plan.rewards[0]!.expectedAt).toEqual(date(15));
  });
  it("end-only confirmation does not move relatives", () => {
    const plan = run(
      [member("anchor", 10), member("other", 15)],
      [],
      null,
      date(24),
    );
    expect(plan.offsetMs).toBe(0);
    expect(plan.members.find((m) => m.id === "other")!.after.startsAt).toEqual(
      date(15),
    );
    expect(plan.members.find((m) => m.id === "anchor")!.after.endsAt).toEqual(
      date(24),
    );
  });
  it("keeps null ends and undated rewards null", () => {
    const open = {
      ...member("anchor", 10),
      endsAt: null,
      endsAtPrecision: null,
      confirmation: { startsAt: "PROJECTED", endsAt: null } as const,
    };
    expect(
      run([open], [{ ...reward("undated"), expectedAt: null }]).rewards[0]!
        .expectedAt,
    ).toBeNull();
    expect(run([open]).members[0]!.after.endsAt).toBeNull();
  });
  it("shifts relative rewards once and preserves owned, absolute and unknown dates", () => {
    const plan = run(
      [member("anchor", 10)],
      [
        reward("relative"),
        { ...reward("owned"), ownedDate: true },
        reward("absolute", "anchor", "ABSOLUTE"),
        reward("unknown", "anchor", "UNKNOWN"),
      ],
    );
    for (const item of plan.rewards)
      expect(item.expectedAt).toEqual(date(item.id === "relative" ? 18 : 15));
  });
  it("uses only the additional offset on a revised source", () => {
    const first = run([member("anchor", 10), member("other", 15)]);
    const nextMembers = first.members.map((m) => ({
      ...m.before,
      ...m.after,
      revision: "2",
    }));
    const second = run(nextMembers, [], date(14));
    expect(
      second.members.find((m) => m.id === "other")!.after.startsAt,
    ).toEqual(date(19));
    expect(run(nextMembers).offsetMs).toBe(0);
  });
  it("rejects invalid resulting ranges rather than partially moving", () => {
    const partial = {
      ...member("partial", 10),
      confirmation: { startsAt: "PROJECTED", endsAt: "OFFICIAL" } as const,
    };
    expect(() => run([member("anchor", 10), partial], [], date(25))).toThrow(
      "invalid date range",
    );
  });
  it("rejects duplicate members, rewards, and unrelated reward parents", () => {
    expect(() => run([member("anchor", 10), member("anchor", 10)])).toThrow(
      "more than once",
    );
    expect(() =>
      run([member("anchor", 10)], [reward("same"), reward("same")]),
    ).toThrow("more than once");
    expect(() =>
      run([member("anchor", 10)], [reward("outside", "outside")]),
    ).toThrow("outside the family");
  });
  it("fingerprints dates and revisions, independently of member order", () => {
    const a = member("anchor", 10),
      b = member("other", 15);
    expect(run([a, b]).fingerprint).toBe(run([b, a]).fingerprint);
    expect(run([a, b]).fingerprint).not.toBe(
      run([{ ...a, revision: "2" }, b]).fingerprint,
    );
  });
  it("does not mutate inputs", () => {
    const members = [member("anchor", 10)],
      rewards = [reward("relative")];
    const before = JSON.stringify({ members, rewards });
    run(members, rewards);
    expect(JSON.stringify({ members, rewards })).toBe(before);
  });
});
