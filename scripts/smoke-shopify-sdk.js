import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";

// Exercise SDK 4.x against the actual Prisma schema with invented credentials.
// No Shopify or other live endpoint is contacted.
const folder = mkdtempSync(join(tmpdir(), "supplier-sdk-smoke-"));
const databasePath = join(folder, "sessions.sqlite");
const db = new DatabaseSync(databasePath);
db.exec(readFileSync(new URL("../prisma/migrations/20240530213853_create_session_table/migration.sql", import.meta.url), "utf8"));
db.close();
const prisma = new PrismaClient({ datasourceUrl: `file:${databasePath}` });
const shop = "sdk-smoke.myshopify.com";
const id = `offline_${shop}`;
const originalFetch = globalThis.fetch;
let refreshCalls = 0;
let productCalls = 0;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url || input.toString();
  const body = JSON.parse(init?.body || "{}");
  if (url === `https://${shop}/admin/oauth/access_token`) {
    assert.equal(body.grant_type, "refresh_token");
    assert.equal(body.refresh_token, "old-refresh-fixture");
    refreshCalls++;
    return Response.json({ access_token: "new-access-fixture", scope: "read_products", expires_in: 3600,
      refresh_token: "new-refresh-fixture", refresh_token_expires_in: 86400 });
  }
  if (url === `https://${shop}/admin/api/2026-07/graphql.json`) {
    assert.equal(new Headers(init?.headers).get("X-Shopify-Access-Token"), "new-access-fixture");
    assert.match(body.query, /products/);
    productCalls++;
    return Response.json({ data: { products: { nodes: [{ id: "gid://shopify/Product/1", title: "Fixture" }] } } });
  }
  throw new Error(`Unexpected fixture request: ${url}`);
};
try {
  await import("@shopify/shopify-app-react-router/adapters/node");
  const { ApiVersion, AppDistribution, shopifyApp } = await import("@shopify/shopify-app-react-router/server");
  const { PrismaSessionStorage } = await import("@shopify/shopify-app-session-storage-prisma");
  await prisma.session.create({ data: {
    id, shop, state: "fixture", isOnline: false, scope: "read_products", accessToken: "old-access-fixture",
    expires: new Date(Date.now() - 1000), refreshToken: "old-refresh-fixture",
    refreshTokenExpires: new Date(Date.now() + 86400_000),
  } });
  const app = shopifyApp({ apiKey: "sdk-smoke-key", apiSecretKey: "sdk-smoke-secret", apiVersion: ApiVersion.July26,
    scopes: ["read_products"], appUrl: "https://sdk-smoke.example", authPathPrefix: "/auth",
    sessionStorage: new PrismaSessionStorage(prisma), distribution: AppDistribution.AppStore,
    future: { expiringOfflineAccessTokens: true } });
  for (let i = 0; i < 2; i++) {
    const { admin, session } = await app.unauthenticated.admin(shop);
    assert.equal(session.accessToken, "new-access-fixture");
    const response = await admin.graphql("query { products(first: 1) { nodes { id title } } }");
    assert.equal(response.ok, true);
    assert.equal((await response.json()).data.products.nodes[0].title, "Fixture");
  }
  const persisted = await prisma.session.findUniqueOrThrow({ where: { id } });
  assert.equal(persisted.accessToken, "new-access-fixture");
  assert.equal(persisted.refreshToken, "new-refresh-fixture");
  assert.ok(persisted.expires > new Date());
  assert.ok(persisted.refreshTokenExpires > new Date());
  assert.equal(refreshCalls, 1, "second call must reuse the refreshed session");
  assert.equal(productCalls, 2);
  console.log("Shopify SDK smoke passed: offline refresh, persistence, reuse and product reads (fixtures only).");
} finally {
  globalThis.fetch = originalFetch;
  await prisma.$disconnect();
  rmSync(folder, { recursive: true, force: true });
}
