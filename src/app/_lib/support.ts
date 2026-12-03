const configuredKofiUrl = process.env.NEXT_PUBLIC_KOFI_URL?.trim();

export const kofiSupportUrl =
  configuredKofiUrl && configuredKofiUrl.length > 0
    ? configuredKofiUrl
    : "https://ko-fi.com/fgochronicle";
