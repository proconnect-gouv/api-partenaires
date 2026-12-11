import { Hono } from "hono";
import { contextStorage } from "hono/context-storage";
import { requestId } from "hono/request-id";
import { routePath } from "hono/route";

import type { OidcProvidersConfig } from "#src/allowlist";
import { acting_user_source_fields } from "#src/api/acting_user";
import type { FindUnreachableDomains } from "#src/api/domain_reachable";
import { log, log_enabled } from "#src/api/log";
import type { OidcProvider } from "#src/api/oidc_providers";
import type { VerifyAccessToken } from "#src/api/proconnect";
import {
  create_oidc_clients_router,
  type OidcClientStore,
} from "#src/api/server/oidc_clients";
import { create_oidc_providers_router } from "#src/api/server/oidc_providers";

import {
  type ActingUserEnv,
  create_acting_user_middleware,
  create_token_middleware,
} from "./acting_user_middleware";
import { create_rate_limit_middleware } from "./rate_limit_middleware";
import { create_signature_middleware } from "./signature_middleware";

export type RequestBindings = { peer_address: string | undefined };

export type OidcProviderUpdate =
  | { $addToSet: { attachedEmailDomains: string } }
  | { $pull: { attachedEmailDomains: string } }
  | { $set: { attachedEmailDomains: string[] } };

export interface OidcProviderStore {
  distinct(
    key: "attachedEmailDomains",
    filter: {
      attachedEmailDomains: { $in: string[] };
      uid: { $ne: string };
    },
  ): Promise<string[]>;
  findOne(filter: { uid: string }): Promise<OidcProvider | null>;
  findOneAndUpdate(
    filter: { uid: string },
    update: OidcProviderUpdate,
    options: { returnDocument: "after" | "before" },
  ): Promise<OidcProvider | null>;
}

export function create_app({
  check_ready,
  client_secret_cipher_pass,
  enable_sandbox_endpoint,
  find_unreachable_domains,
  max_timestamp_diff,
  oidc_clients_api_secret,
  oidc_clients,
  oidc_providers_api_secret,
  oidc_providers_config,
  providers,
  rate_limit_per_minute,
  rate_limit_per_minute_per_oidc_provider,
  rate_limit_per_minute_per_user,
  verify_access_token,
}: {
  check_ready: () => Promise<unknown>;
  client_secret_cipher_pass: string;
  enable_sandbox_endpoint: boolean;
  find_unreachable_domains: FindUnreachableDomains;
  max_timestamp_diff: number;
  oidc_clients_api_secret: string;
  oidc_clients: OidcClientStore;
  oidc_providers_api_secret: string;
  oidc_providers_config: OidcProvidersConfig;
  providers: OidcProviderStore;
  rate_limit_per_minute: number;
  rate_limit_per_minute_per_oidc_provider: number;
  rate_limit_per_minute_per_user: number;
  verify_access_token?: VerifyAccessToken;
}) {
  const oidc_providers_middleware = create_signature_middleware({
    api_secret: oidc_providers_api_secret,
    max_timestamp_diff,
  });
  const oidc_providers_rate_limit = create_rate_limit_middleware({
    key: () => "oidc_providers",
    limit_per_minute: rate_limit_per_minute,
  });
  const oidc_provider_rate_limit =
    create_rate_limit_middleware<"/api/oidc_providers/:uid/*">({
      key: (c) => c.req.param("uid"),
      limit_per_minute: rate_limit_per_minute_per_oidc_provider,
    });

  const app = new Hono<{
    Bindings: RequestBindings | undefined;
    Variables: Partial<ActingUserEnv["Variables"]>;
  }>()
    .use(contextStorage(), requestId())
    .use(async (c, next) => {
      const start = performance.now();
      await next();
      const acting_user = c.get("acting_user");
      log("info", {
        duration_ms: Math.round(performance.now() - start),
        event: "http.request",
        "http.request.header.x-forwarded-for": c.req.header("X-Forwarded-For"),
        "http.route": routePath(c, -1),
        method: c.req.method,
        "network.peer.address": c.env?.peer_address,
        path: c.req.path,
        status: c.res.status,
        ...(acting_user && acting_user_source_fields(acting_user)),
      });
      if (c.res.status >= 400 && log_enabled("debug"))
        log("debug", {
          body: await c.res.clone().text(),
          event: "http.response",
          method: c.req.method,
          path: c.req.path,
          status: c.res.status,
        });
    })
    .get("/livez", (c) => c.json({ status: "ok" }))
    .get("/readyz", async (c) => {
      try {
        await check_ready();
        return c.json({ status: "ok" });
      } catch (error) {
        log("debug", { error, event: "readyz.unavailable" });
        return c.json({ status: "unavailable" }, 503);
      }
    })
    .use(
      "/api/oidc_providers/*",
      oidc_providers_middleware,
      oidc_providers_rate_limit,
    )
    .use("/api/oidc_providers/:uid/*", oidc_provider_rate_limit)
    .route(
      "/api/oidc_providers",
      create_oidc_providers_router({
        find_unreachable_domains,
        oidc_providers_config,
        providers,
      }),
    );

  if (verify_access_token)
    app.route(
      "/api/me",
      new Hono()
        .use(
          create_token_middleware({
            rate_limit_key: "me_token",
            rate_limit_per_minute,
            rate_limit_per_minute_per_user,
            verify_access_token,
          }),
        )
        .get("/", (c) => c.json({ email: c.get("acting_user").email })),
    );

  if (enable_sandbox_endpoint)
    app.route(
      "/api/oidc_clients",
      create_oidc_clients_router({
        authenticate: create_acting_user_middleware({
          api_secret: oidc_clients_api_secret,
          max_timestamp_diff,
          rate_limit_per_minute,
          rate_limit_per_minute_per_user,
          verify_access_token,
        }),
        client_secret_cipher_pass,
        oidc_clients,
      }),
    );
  else
    app.route(
      "/api/oidc_clients",
      new Hono()
        .use(
          create_signature_middleware({
            api_secret: oidc_clients_api_secret,
            max_timestamp_diff,
          }),
          create_rate_limit_middleware({
            key: () => "oidc_clients",
            limit_per_minute: rate_limit_per_minute,
          }),
        )
        .all("*", (c) => c.json({ error: "sandbox_disabled" }, 403)),
    );

  return app.onError((err, c) => {
    log("error", { error: err, event: "http.error", path: c.req.path });
    return c.json({ detail: "Internal Server Error" }, 500);
  });
}
