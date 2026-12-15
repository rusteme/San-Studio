import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  accountId: "31342b2334cb8aa6541ab4072304af15",
  worker: defineWorker({
    name: "san-studio",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-08",
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({
        id: "51b4f9d6-9a8f-4caa-a763-e6731eb58587",
        name: "san-studio-db",
      }),
    },
  }),
});
