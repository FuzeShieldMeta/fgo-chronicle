export interface CampaignDeadline {
  id: string;
  label: string;
  startsAt: Date;
  endsAt: Date;
  precision: "EXACT" | "DATE_ONLY";
  sourceUrl?: string;
  note?: string;
}

const deadlinesByEventSourceKey: Readonly<
  Record<string, readonly CampaignDeadline[]>
> = {
  // Verified against https://news.fate-go.jp/2026/09/3500man/ (JP 2–11 Sep 2026 -> projected NA 2–11 Sep 2028).
  "fandom:JP:page:692130:projection:NA": [
    {
      id: "35m-commemorative-ticket-exchange",
      label: "Commemorative ticket exchange",
      startsAt: new Date("2028-09-02T04:00:00.000Z"),
      endsAt: new Date("2028-09-11T03:59:59.000Z"),
      precision: "EXACT",
      sourceUrl: "https://news.fate-go.jp/2026/09/3500man/",
      note: "Exchange window ends five days before the main 35M Downloads Campaign concludes.",
    },
  ],
};

export function campaignDeadlinesForEvent(
  sourceKey: string,
): CampaignDeadline[] {
  const deadlines = deadlinesByEventSourceKey[sourceKey];
  if (!deadlines?.length) return [];
  return deadlines.map((deadline) => ({
    ...deadline,
    startsAt: new Date(deadline.startsAt),
    endsAt: new Date(deadline.endsAt),
  }));
}
