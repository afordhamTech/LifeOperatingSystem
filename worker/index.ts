// Cloudflare worker entry. Static files (the app) are served straight from
// dist/public; wrangler.toml sends only /api/checkpoints/* here first. Any
// other request that reaches this script gets exactly what the static
// assets would have answered, so the rest of the site behaves as before.
import { handleApiRequest, type CheckpointWorkerEnv } from "../src/lib/checkpoints/worker-handler";

type Env = CheckpointWorkerEnv & {
  ASSETS: { fetch(request: Request): Promise<Response> };
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/checkpoints/")) return handleApiRequest(request, env);
    return env.ASSETS.fetch(request);
  },
};
