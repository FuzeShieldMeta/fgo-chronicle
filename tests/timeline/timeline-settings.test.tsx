import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TimelineSettingsDetails } from "~/app/timeline/_components/timeline-settings";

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
    expect(html.indexOf("Data and sync")).toBeLessThan(
      html.indexOf("Appearance"),
    );
    expect(html).toContain('aria-label="Appearance"');
    expect(html).toContain('id="timeline-methodology-button"');
    expect(html).toContain('id="timeline-settings-heading"');
  });

  it("opens account controls without exposing identity data", () => {
    const html = renderToStaticMarkup(
      <TimelineSettingsDetails signedIn onClose={() => undefined} />,
    );

    expect(html).toContain(">Manage account</button>");
    expect(html).not.toContain("Sign in with Google");
    expect(html).not.toContain("user-1");
  });
});
