// The /api/* side of the Cloudflare worker (worker/index.ts wires it up).
// Only one route: GET /api/checkpoints/<token>, the private read-only link.
// It asks Supabase's life_checkpoints_for_link with the public publishable
// key; the token alone decides whose checkpoints come back. Nothing here
// logs the token or the checkpoint text.
import { formatCheckpointsForAI, type CheckpointForAI } from "./format";

export type CheckpointWorkerEnv = {
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
};

const TOKEN_PATH = /^\/api\/checkpoints\/([A-Za-z0-9_-]{32,128})\/?$/;

function textResponse(status: number, body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}

function isCheckpointList(value: unknown): value is CheckpointForAI[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item !== null &&
        typeof item === "object" &&
        typeof (item as CheckpointForAI).thread === "string" &&
        typeof (item as CheckpointForAI).body === "string" &&
        typeof (item as CheckpointForAI).saved_at === "string",
    )
  );
}

export async function handleApiRequest(
  request: Request,
  env: CheckpointWorkerEnv,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<Response> {
  const url = new URL(request.url);
  const match = TOKEN_PATH.exec(url.pathname);
  if (!match) return textResponse(404, "Not found.\n");
  if (request.method !== "GET") return textResponse(405, "Only GET is supported.\n", { Allow: "GET" });

  const base = env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!base || !key) {
    return textResponse(503, "Checkpoint links aren't set up on this deployment. Nothing was read.\n");
  }

  let answer: Response;
  try {
    answer = await fetchImpl(`${base}/rest/v1/rpc/life_checkpoints_for_link`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ link_token: match[1] }),
    });
  } catch {
    return textResponse(502, "Couldn't reach the checkpoint store. Nothing was read, which doesn't mean nothing is saved. Try again.\n");
  }
  if (!answer.ok) {
    return textResponse(
      502,
      `Couldn't read checkpoints (the store answered ${answer.status}). Nothing was read, which doesn't mean nothing is saved.\n`,
    );
  }

  const data: unknown = await answer.json().catch(() => undefined);
  if (data === null) return textResponse(404, "This link isn't active. Make a new one in Life OS.\n");
  const checkpoints = (data as { checkpoints?: unknown } | undefined)?.checkpoints;
  if (!isCheckpointList(checkpoints)) {
    return textResponse(502, "The checkpoint store sent an answer this link doesn't understand. Nothing was read.\n");
  }
  return textResponse(200, formatCheckpointsForAI(checkpoints, now()));
}
