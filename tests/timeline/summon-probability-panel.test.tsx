import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SummonProbabilityPanel } from "~/app/timeline/_components/summon-probability-panel";

describe("SummonProbabilityPanel", () => {
  it("shows preset and custom multi rows for NP1 through NP6", () => {
    const html = renderToStaticMarkup(
      <SummonProbabilityPanel
        settings={{
          startingNp: 0,
          currentGuaranteedCount: 0,
          rate: 0.008,
          guaranteedEligible: true,
        }}
        onUsePlan={vi.fn()}
      />,
    );

    expect(html).toContain("Summons to probability");
    expect(html).toContain("Probability to summons");
    expect(html).toContain("Single summons");
    expect(html).toContain("Multis");
    expect(html).toContain("Summons");
    expect(html).toContain("NP1");
    expect(html).toContain("NP6");
    expect(html).toContain("Total Pulls (10+1)");
    expect(html).toContain("SQ Cost");
    expect(html).toContain("330-Pull Pity");
    expect(html).not.toContain("NP1+ Chance");
    expect(html).toContain("Use this plan");
    expect(html).toContain("sixth obtained copy");
    expect(html).toContain(">30</th>");
    expect(html).toContain(">900</td>");
  });

  it("uses current NP and current summon count in the table", () => {
    const html = renderToStaticMarkup(
      <SummonProbabilityPanel
        settings={{
          startingNp: 2,
          currentGuaranteedCount: 329,
          rate: 0.008,
          guaranteedEligible: true,
        }}
        onUsePlan={vi.fn()}
      />,
    );

    expect(html).toContain("100.00%");
    expect(html).toContain("Chance of reaching NP1 through NP6");
    expect(html).toContain("SR estimate · 2.1%");
  });
});
