// Links that hand a checkpoint to another app. Chat sites sit behind proxies
// that reject very long URLs, so a long checkpoint opens an empty chat and
// relies on the copy the button made a moment earlier.
const MAX_ENCODED_QUERY = 6000;

function withQuery(base: string, emptyUrl: string, text: string): string {
  const encoded = encodeURIComponent(text);
  return encoded.length <= MAX_ENCODED_QUERY ? `${base}${encoded}` : emptyUrl;
}

/** A new ChatGPT chat started with the text, when it's short enough. */
export function chatGptUrl(text: string): string {
  return withQuery("https://chatgpt.com/?q=", "https://chatgpt.com/", text);
}

/** A new Claude chat started with the text, when it's short enough. */
export function claudeUrl(text: string): string {
  return withQuery("https://claude.ai/new?q=", "https://claude.ai/new", text);
}

/** Whether chatGptUrl/claudeUrl can carry this text in the link itself. */
export function fitsInLink(text: string): boolean {
  return encodeURIComponent(text).length <= MAX_ENCODED_QUERY;
}

/**
 * The text a share-sheet Shortcut put after "#capture=". The fragment never
 * reaches the server, so the checkpoint stays out of request logs.
 */
export function readCaptureFragment(hash: string): string | null {
  const match = hash.match(/^#?capture=([\s\S]*)$/);
  if (!match) return null;
  let text: string;
  try {
    text = decodeURIComponent(match[1].replace(/\+/g, " "));
  } catch {
    return null;
  }
  return text.trim() ? text : null;
}

/** The private read-only link for a token. */
export function readLinkUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/api/checkpoints/${token}`;
}
