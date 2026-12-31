/** Parses "button text | https://example.com" into its two parts. */
export function parseLinkInput(raw: string): { text: string; url: string } | null {
  const parts = raw.split(/[|｜]/).map((s) => s.trim());
  if (parts.length !== 2) return null;
  const [text, url] = parts;
  if (!text || Array.from(text).length > 64) return null;
  if (!/^(https?:\/\/|tg:\/\/)\S+$/i.test(url) || url.length > 2000) return null;
  return { text, url };
}

/** True when the user wants to remove a caption or a link button. */
export function parseWordLinkInput(raw: string): { word: string; url: string } | null {
  const parts = raw.split(/[|｜]/).map((s) => s.trim());
  if (parts.length !== 2) return null;
  const [word, url] = parts;
  if (!word) return null;
  if (!/^(https?:\/\/|tg:\/\/)\S+$/i.test(url) || url.length > 2000) return null;
  return { word, url };
}

export function isClearCommand(raw: string): boolean {
  const t = raw.trim();
  return t === "-" || t === "−" || t === "حذف" || t === "حذف لینک";
}
