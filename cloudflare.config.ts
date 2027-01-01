import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker.js" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "houselet",
    compatibilityDate: "2026-12-17",
    entrypoint,
    workersDev: true,
    observability: { enabled: true },
    env: {
      DB: bindings.d1({ name: "houselet", id: "9ce25636-3d27-4ce8-b03d-f2e2380ea012" }),
      AI: bindings.ai({ dev: { remote: true } }),
    },
  },
});
