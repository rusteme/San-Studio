import { AsyncLocalStorage } from "node:async_hooks";
import type { DurableObjectNamespace, DurableObjectState, Request as WorkerRequest } from "@cloudflare/workers-types";
import { initSchema, type StudioStorage } from "./src/lib/db";

// @ts-expect-error OpenNext generates this module after the Next.js build.
import next from "./.open-next/worker.js";

interface Env {
  SAN_PREVIEW?: string;
  BACKUPS?: StudioStorage["backups"];
  STUDIO: DurableObjectNamespace;
  ADMIN_DEFAULT_PASSWORD?: string;
  SESSION_SECRET?: string;
}

const context = new AsyncLocalStorage<StudioStorage>();

globalThis.getSanStudioStorage = () => {
  const storage = context.getStore();
  if (!storage) {
    throw new Error("Studio storage is unavailable outside the request.");
  }
  return storage;
};

export class Studio {
  private readonly storage: StudioStorage;

  constructor(private readonly state: DurableObjectState, private readonly env: Env) {
    const storage = state.storage;
    const sql = storage.sql;
    this.storage = {
      backups: env.BACKUPS,
      db: {
        exec(query) {
          sql.exec(query).toArray();
        },
        prepare(query) {
          return {
            get: (...params) => sql.exec(query, ...params).toArray()[0],
            all: (...params) => sql.exec(query, ...params).toArray(),
            run: (...params) => {
              sql.exec(query, ...params).toArray();
            },
          };
        },
      },
      transaction: (fn) => storage.transactionSync(fn),
    };
    this.storage.transaction(() => initSchema(this.storage.db));
  }

  fetch(request: Request): Promise<Response> {
    return context.run(this.storage, () =>
      next.fetch(request, this.env, { waitUntil: (promise: Promise<unknown>) => this.state.waitUntil(promise) }),
    );
  }
}

export default {
  fetch(request: WorkerRequest, env: Env) {
    const path=new URL(request.url).pathname;
    if(env.SAN_PREVIEW==="isolated") {
      if(path==="/") return Response.redirect(new URL("/demo",request.url).href,302);
      if(path!=="/demo"&&!path.startsWith("/_next/static/"))return new Response("Preview only",{status:404});
      return next.fetch(request,env,{waitUntil:()=>{}});
    }
    if(path==="/demo")return new Response("Not found",{status:404});
    if ((env.SESSION_SECRET?.length ?? 0) < 32 || (env.ADMIN_DEFAULT_PASSWORD?.length ?? 0) < 16) {
      return new Response("Studio setup is incomplete.", { status: 503 });
    }

    return env.STUDIO.get(env.STUDIO.idFromName("production")).fetch(request);
  },
};
