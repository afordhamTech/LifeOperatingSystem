import { describe, expect, test, vi } from "vitest";
import { handleApiRequest } from "./worker-handler";

const env = { SUPABASE_URL: "https://example.supabase.co/", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" };
const token = "A".repeat(43);
const url = `https://chancetheory.app/api/checkpoints/${token}`;
const now = () => new Date("2026-12-15T12:00:00Z");

function answer(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

describe("private checkpoint link", () => {
  test("asks the store with the token and returns readable text", async () => {
    const fetchImpl = answer({ checkpoints: [{ thread: "MCAT", body: "CARS passage 4", saved_at: "2026-12-15T09:00:00Z" }] });
    const response = await handleApiRequest(new Request(url), env, fetchImpl as unknown as typeof fetch, now);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(await response.text()).toContain("## MCAT");
    const [calledUrl, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe("https://example.supabase.co/rest/v1/rpc/life_checkpoints_for_link");
    expect(JSON.parse(String(init.body))).toEqual({ link_token: token });
    expect((init.headers as Record<string, string>).apikey).toBe("sb_publishable_test");
  });

  test("an empty list is a working link with nothing saved", async () => {
    const response = await handleApiRequest(new Request(url), env, answer({ checkpoints: [] }) as unknown as typeof fetch, now);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("No checkpoints are saved yet.");
  });

  test("an unknown or turned-off link says so", async () => {
    const response = await handleApiRequest(new Request(url), env, answer(null) as unknown as typeof fetch, now);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("isn't active");
  });

  test("a store failure is reported as a failure, never as an empty list", async () => {
    const down = await handleApiRequest(new Request(url), env, answer({ message: "boom" }, 500) as unknown as typeof fetch, now);
    expect(down.status).toBe(502);
    expect(await down.text()).toContain("doesn't mean nothing is saved");

    const unreachable = vi.fn(async () => {
      throw new TypeError("network");
    });
    const offline = await handleApiRequest(new Request(url), env, unreachable as unknown as typeof fetch, now);
    expect(offline.status).toBe(502);

    const odd = await handleApiRequest(new Request(url), env, answer({ rows: [] }) as unknown as typeof fetch, now);
    expect(odd.status).toBe(502);
  });

  test("rejects bad paths, short tokens, other methods and a missing setup", async () => {
    const fetchImpl = answer({ checkpoints: [] });
    const f = fetchImpl as unknown as typeof fetch;
    expect((await handleApiRequest(new Request("https://x/api/other"), env, f, now)).status).toBe(404);
    expect((await handleApiRequest(new Request("https://x/api/checkpoints/short"), env, f, now)).status).toBe(404);
    expect((await handleApiRequest(new Request(url, { method: "POST" }), env, f, now)).status).toBe(405);
    expect((await handleApiRequest(new Request(url), {}, f, now)).status).toBe(503);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
