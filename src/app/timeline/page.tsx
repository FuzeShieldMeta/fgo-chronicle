import { permanentRedirect } from "next/navigation";

type TimelineSearchParams = Record<string, string | string[] | undefined>;

function buildRedirectTarget(searchParams: TimelineSearchParams): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        query.append(key, item);
      }
    } else if (typeof value === "string") {
      query.append(key, value);
    }
  }
  const serialised = query.toString();
  return serialised.length > 0 ? `/?${serialised}` : "/";
}

export default async function TimelineRedirectPage({
  searchParams,
}: {
  searchParams: Promise<TimelineSearchParams>;
}) {
  permanentRedirect(buildRedirectTarget(await searchParams));
}
