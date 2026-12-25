export function buildBreadcrumbJsonLd(
  items: readonly { name: string; path: string }[],
  siteUrl: string | URL = "https://fgochronicle.com",
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(({ name, path }, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item: new URL(path, siteUrl).href,
    })),
  };
}

export function serialiseJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function buildWebApplicationJsonLd(input: {
  name: string;
  url: string;
  description: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: input.name,
    url: input.url,
    description: input.description,
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Any",
    isAccessibleForFree: true,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
  };
}

export type FaqItem = {
  question: string;
  answer: string;
};

export function buildFaqPageJsonLd(items: readonly FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildServantJsonLd(input: {
  name: string;
  url: string;
  alternateNames: readonly string[];
  sameAs?: readonly string[];
}) {
  const sameAs = (input.sameAs ?? []).filter(Boolean);
  return {
    "@context": "https://schema.org",
    "@type": "Thing",
    name: input.name,
    url: input.url,
    ...(input.alternateNames.length > 0
      ? { alternateName: [...input.alternateNames] }
      : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}
