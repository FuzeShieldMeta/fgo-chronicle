import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FamilyNameForm } from "~/app/curator/_components/curator-family-name";
vi.mock("~/trpc/react", () => ({
  api: {
    useUtils: () => ({
      curator: {
        previewFamilyName: { fetch: vi.fn() },
        history: { invalidate: vi.fn() },
      },
    }),
    curator: {
      publishFamilyName: {
        useMutation: () => ({ isPending: false, mutate: vi.fn() }),
      },
    },
  },
}));
describe("family-name editor", () => {
  it("requires a preview and explains what will not change", () => {
    const html = renderToStaticMarkup(
      <FamilyNameForm
        family={{ id: "family", name: "Imported", curation: null } as never}
        onDirtyChange={() => undefined}
        onPublished={async () => undefined}
      />,
    );
    expect(html).toContain("Preview name");
    expect(html).not.toContain("Save family name");
    expect(html).toContain(
      "not event or banner names, dates, rewards or summon plans",
    );
    expect(html).toContain("Displayed name");
    expect(html).toContain("Reason");
  });
});
