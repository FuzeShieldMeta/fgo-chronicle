export function buildFocusHref(key: string): string {
  return `/#focus=${encodeURIComponent(key)}`;
}

export function readFocusTargetFromLocation(
  location: Pick<Location, "hash" | "search">,
): string | null {
  try {
    const rawHash = location.hash.startsWith("#")
      ? location.hash.slice(1)
      : location.hash;
    if (rawHash) {
      const hashFocus = new URLSearchParams(rawHash).get("focus")?.trim();
      if (hashFocus) return hashFocus;
    }
  } catch {
    // Ignore malformed hash parameters.
  }

  try {
    const queryFocus = new URLSearchParams(location.search)
      .get("focus")
      ?.trim();
    if (queryFocus) return queryFocus;
  } catch {
    // Ignore malformed search parameters.
  }

  return null;
}

export function stripFocusFromUrl(href: string): string | null {
  try {
    const url = new URL(href);
    let changed = false;

    if (url.searchParams.has("focus")) {
      url.searchParams.delete("focus");
      changed = true;
    }

    if (url.hash) {
      const rawHash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
      const hashParams = new URLSearchParams(rawHash);
      if (hashParams.has("focus")) {
        hashParams.delete("focus");
        const serialisedHash = hashParams.toString();
        url.hash = serialisedHash ? `#${serialisedHash}` : "";
        changed = true;
      }
    }

    return changed ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch {
    return null;
  }
}

export function matchFocusEntry<T extends { key: string }>(
  entries: readonly T[],
  rawFocus: string,
): T | undefined {
  const normalised = rawFocus.startsWith("banner:banner:")
    ? rawFocus.slice("banner:".length)
    : rawFocus;
  const baseBannerKey = normalised.startsWith("banner:")
    ? `banner:${normalised.slice("banner:".length).split(":")[0]}`
    : null;
  return entries.find(
    (candidate) =>
      candidate.key === normalised ||
      (baseBannerKey !== null && candidate.key === baseBannerKey),
  );
}
