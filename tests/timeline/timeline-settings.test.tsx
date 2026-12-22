import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TimelineDetailsPlaceholder } from "~/app/timeline/_components/timeline-entry-details";
import { TimelineSettingsDetails } from "~/app/timeline/_components/timeline-settings";
import { emptyForecastBalances } from "~/app/timeline/_lib/player-forecast";

describe("Timeline settings", () => {
  it("promotes Google cloud sync at the top of settings when signed out", () => {
    const html = renderToStaticMarkup(
      <TimelineSettingsDetails signedIn={false} onClose={() => undefined} />,
    );

    expect(html).toContain('id="timeline-account-button"');
    expect(html).toContain(">Sign in with Google</button>");
    expect(html).toContain(
      "Only an account ID is saved, with no access to your email or Google Drive.",
    );
    expect(html.indexOf("Cloud sync")).toBeLessThan(
      html.indexOf("Timeline &amp; appearance"),
    );
    expect(html).toContain('role="group" aria-label="Appearance"');
    expect(html).toContain('id="timeline-methodology-button"');
    expect(html).toContain('id="timeline-settings-heading"');
    expect(html).toContain("Tools, help &amp; about");
  });

  it("renders Settings sections in canonical order when all slots are provided", () => {
    const html = renderToStaticMarkup(
      <TimelineSettingsDetails
        signedIn={false}
        onClose={() => undefined}
        timelineDisplay={<div>Display slot</div>}
        forecastProfile={<div>Profile slot</div>}
        backupControls={<div>Backup slot</div>}
        lastCheckedAt={new Date("2026-12-21T00:00:00Z")}
      />,
    );

    const syncIdx = html.indexOf("Cloud sync");
    const displayIdx = html.indexOf("Timeline &amp; appearance");
    const profileIdx = html.indexOf("Forecast profile");
    const backupIdx = html.indexOf("Local backup &amp; reset");
    const aboutIdx = html.indexOf("Tools, help &amp; about");
    expect(syncIdx).toBeGreaterThan(-1);
    expect(syncIdx).toBeLessThan(displayIdx);
    expect(displayIdx).toBeLessThan(profileIdx);
    expect(profileIdx).toBeLessThan(backupIdx);
    expect(backupIdx).toBeLessThan(aboutIdx);
    expect(html).toContain('dateTime="2026-12-21">Dec 21, 2026</time>');
    expect(html).toContain("Privacy policy");
  });

  it("omits Schedule data updated when lastCheckedAt is missing or invalid", () => {
    const missingHtml = renderToStaticMarkup(
      <TimelineSettingsDetails signedIn={false} onClose={() => undefined} />,
    );
    expect(missingHtml).not.toContain("Schedule data updated");

    const invalidHtml = renderToStaticMarkup(
      <TimelineSettingsDetails
        signedIn={false}
        onClose={() => undefined}
        lastCheckedAt={new Date("not-a-date")}
      />,
    );
    expect(invalidHtml).not.toContain("Schedule data updated");
    expect(invalidHtml).not.toContain("Invalid Date");
  });

  it("opens account controls without exposing identity data", () => {
    const html = renderToStaticMarkup(
      <TimelineSettingsDetails signedIn onClose={() => undefined} />,
    );

    expect(html).toContain(">Active</span>");
    expect(html).toContain(">Manage account</button>");
    expect(html).not.toContain("Sign in with Google");
    expect(html).not.toContain("user-1");
  });

  it("shows Getting started without a profile, Back up your planner when signed out with a profile, and neither when signed in", () => {
    const profile = {
      version: 2 as const,
      snapshot: {
        effectiveDate: "2026-12-21",
        balances: emptyForecastBalances,
      },
      cumulativeLoginCount: 100,
      consecutiveLoginDay: null,
      includeMonthlyManaPrismTickets: true,
      includeWeeklyMasterMissions: true,
    };

    const newUserHtml = renderToStaticMarkup(
      <TimelineDetailsPlaceholder
        profile={null}
        signedIn={false}
        onOpenProfile={() => undefined}
        onOpenAccount={() => undefined}
      />,
    );
    expect(newUserHtml).toContain("Getting started");
    expect(newUserHtml).not.toContain("Back up your planner");

    const returningLocalHtml = renderToStaticMarkup(
      <TimelineDetailsPlaceholder
        profile={profile}
        signedIn={false}
        onOpenProfile={() => undefined}
        onOpenAccount={() => undefined}
      />,
    );
    expect(returningLocalHtml).not.toContain("Getting started");
    expect(returningLocalHtml).toContain("Back up your planner");
    expect(returningLocalHtml).toContain(
      'aria-label="Dismiss cloud backup prompt"',
    );

    const signedInHtml = renderToStaticMarkup(
      <TimelineDetailsPlaceholder
        profile={profile}
        signedIn
        onOpenProfile={() => undefined}
        onOpenAccount={() => undefined}
      />,
    );
    expect(signedInHtml).not.toContain("Getting started");
    expect(signedInHtml).not.toContain("Back up your planner");
  });

  it("renders crawlable internal links in the Details idle footer for every user state", () => {
    const profile = {
      version: 2 as const,
      snapshot: {
        effectiveDate: "2026-12-21",
        balances: emptyForecastBalances,
      },
      cumulativeLoginCount: 100,
      consecutiveLoginDay: null,
      includeMonthlyManaPrismTickets: true,
      includeWeeklyMasterMissions: true,
    };

    for (const variant of [
      { profile: null, signedIn: false },
      { profile, signedIn: false },
      { profile, signedIn: true },
    ]) {
      const html = renderToStaticMarkup(
        <TimelineDetailsPlaceholder
          profile={variant.profile}
          signedIn={variant.signedIn}
          scheduleYear={2027}
          includeNextScheduleYear={false}
          onOpenProfile={() => undefined}
          onOpenAccount={() => undefined}
        />,
      );
      expect(html).toContain('href="/servants"');
      expect(html).toContain('href="/pity-calculator"');
      expect(html).toContain('href="/schedule/2027"');
      expect(html).toContain("2027 schedule");
      expect(html).not.toContain('href="/schedule/2028"');
      expect(html).toContain('href="/methodology"');
      expect(html).toContain('href="/privacy"');
    }

    const decemberHtml = renderToStaticMarkup(
      <TimelineDetailsPlaceholder
        profile={null}
        signedIn={false}
        scheduleYear={2026}
        includeNextScheduleYear={true}
        onOpenProfile={() => undefined}
        onOpenAccount={() => undefined}
      />,
    );
    expect(decemberHtml).toContain('href="/schedule/2026"');
    expect(decemberHtml).toContain('href="/schedule/2027"');
    expect(decemberHtml).toContain("2027 schedule");
  });
});
