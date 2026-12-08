import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TimelineSettingsDetails } from "~/app/timeline/_components/timeline-settings";

describe("Timeline settings", () => {
  it("opens optional sync information when signed out", () => {
    const html = renderToStaticMarkup(
      <TimelineSettingsDetails signedIn={false} onClose={() => undefined} />,
    );

    expect(html).toContain('id="timeline-account-button"');
    expect(html).toContain("Sign in to use your planner on other devices.");
    expect(html).toContain('aria-label="Appearance"');
    expect(html).toContain('id="timeline-methodology-button"');
    expect(html).toContain('id="timeline-settings-heading"');
    expect(html).not.toContain("Google");
  });

  it("opens account controls without exposing identity data", () => {
    const html = renderToStaticMarkup(
      <TimelineSettingsDetails signedIn onClose={() => undefined} />,
    );

    expect(html).toContain(">Manage account</button>");
    expect(html).not.toContain("Sign-in options");
    expect(html).not.toContain("user-1");
  });
});
