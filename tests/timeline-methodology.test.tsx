import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MethodologyContent } from "~/app/methodology/_components/methodology-content";
import MethodologyPage from "~/app/methodology/page";
import { TimelineMethodologyDetails } from "~/app/timeline/_components/timeline-methodology";
import {
  TimelineSettingsDetails,
  TimelineSettingsProvider,
} from "~/app/timeline/_components/timeline-settings";

describe("shared methodology content", () => {
  it("renders identical content in the page and sidebar", () => {
    const content = renderToStaticMarkup(<MethodologyContent />);
    const pageHtml = renderToStaticMarkup(<MethodologyPage />);
    const noteMarker = '<aside class="content-note">';
    const [beforeNote, afterNote] = content.split(noteMarker);
    expect(pageHtml).toContain(beforeNote);
    expect(pageHtml).toContain(`${noteMarker}${afterNote}`);
    expect(pageHtml.indexOf("Frequently asked questions")).toBeLessThan(
      pageHtml.indexOf(noteMarker),
    );
    const sidebar = renderToStaticMarkup(
      <TimelineMethodologyDetails onClose={() => undefined} />,
    );
    expect(sidebar).toContain(
      renderToStaticMarkup(<MethodologyContent headingLevel={3} />),
    );
    expect(
      renderToStaticMarkup(<MethodologyContent headingLevel={3} />).replace(
        /<\/?h3>/gu,
        "",
      ),
    ).toBe(content.replace(/<\/?h2>/gu, ""));
    expect(sidebar).toContain('id="timeline-methodology-heading"');
    expect(sidebar).toContain('class="timeline-close-button"');
  });

  it("keeps the forecast help action inside timeline settings", () => {
    const html = renderToStaticMarkup(
      <TimelineSettingsProvider>
        <TimelineSettingsDetails signedIn={false} onClose={() => undefined} />
      </TimelineSettingsProvider>,
    );
    expect(html).toMatch(/<button[^>]+id="timeline-methodology-button"/u);
  });
});
