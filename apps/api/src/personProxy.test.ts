import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import { config } from "./config.js";
import { issueRoutes } from "./routes/issues.js";

test("person entity proxy routes validate parameters, forward auth and payloads, and preserve upstream errors", async () => {
  const originalUrl = config.larkAgentUrl;
  const originalToken = config.larkAgentToken;
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; method: string; auth: string | null; body: string }> = [];

  config.larkAgentUrl = "http://lark-agent.test";
  config.larkAgentToken = "person-proxy-token";
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? "GET",
      auth: headers.get("authorization"),
      body: typeof init?.body === "string" ? init.body : ""
    });
    if (url.endsWith("/facets/999")) {
      return new Response(JSON.stringify({ code: "NOT_FOUND", message: "未找到对应的认知记录" }), { status: 404 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  const app = Fastify();
  await issueRoutes(app);

  try {
    assert.equal((await app.inject({ method: "GET", url: "/api/lark/persons/badid" })).statusCode, 400);
    assert.equal((await app.inject({ method: "DELETE", url: "/api/lark/persons/ou_a1/facets/notnum" })).statusCode, 400);

    assert.equal((await app.inject({ method: "GET", url: "/api/lark/persons?q=akai&limit=20" })).statusCode, 200);
    assert.equal((await app.inject({ method: "GET", url: "/api/lark/persons/ou_a1?previewGroupChatId=oc_grp1" })).statusCode, 200);
    assert.equal((await app.inject({ method: "PATCH", url: "/api/lark/persons/ou_a1", payload: { preferredAddress: "阿凯" } })).statusCode, 200);
    assert.equal((await app.inject({ method: "POST", url: "/api/lark/persons/ou_a1/facets", payload: { dimension: "style", statement: "先看结论" } })).statusCode, 200);
    assert.equal((await app.inject({ method: "PATCH", url: "/api/lark/persons/ou_a1/facets/3", payload: { lockedByOwner: true } })).statusCode, 200);
    assert.equal((await app.inject({ method: "DELETE", url: "/api/lark/persons/ou_a1/facets/999" })).statusCode, 404);
    assert.equal((await app.inject({ method: "POST", url: "/api/lark/persons/ou_a1/memories", payload: { category: "commitment", content: "周五复盘" } })).statusCode, 200);
    assert.equal((await app.inject({ method: "PATCH", url: "/api/lark/persons/ou_a1/memories/4", payload: { status: "resolved" } })).statusCode, 200);
    assert.equal((await app.inject({ method: "DELETE", url: "/api/lark/persons/ou_a1/memories/4" })).statusCode, 200);
    assert.equal((await app.inject({ method: "GET", url: "/api/lark/persons/ou_a1/evolutions?limit=10" })).statusCode, 200);
    assert.equal((await app.inject({ method: "POST", url: "/api/lark/persons/ou_a1/evolve", payload: { dryRun: true } })).statusCode, 200);
    assert.equal((await app.inject({ method: "GET", url: "/api/lark/persons/group-digest/settings" })).statusCode, 200);
    assert.equal((await app.inject({ method: "PUT", url: "/api/lark/persons/group-digest/settings", payload: { mode: "allowlist", allowlist: ["oc_grp1"] } })).statusCode, 200);
    assert.equal((await app.inject({ method: "POST", url: "/api/lark/persons/group-digest/run", payload: { chatId: "oc_grp1", dryRun: true } })).statusCode, 200);

    assert.deepEqual(
      calls.map((c) => [c.method, c.url, c.auth]),
      [
        ["GET", "http://lark-agent.test/v1/persons?q=akai&limit=20", "Bearer person-proxy-token"],
        ["GET", "http://lark-agent.test/v1/persons/ou_a1?previewGroupChatId=oc_grp1", "Bearer person-proxy-token"],
        ["PATCH", "http://lark-agent.test/v1/persons/ou_a1", "Bearer person-proxy-token"],
        ["POST", "http://lark-agent.test/v1/persons/ou_a1/facets", "Bearer person-proxy-token"],
        ["PATCH", "http://lark-agent.test/v1/persons/ou_a1/facets/3", "Bearer person-proxy-token"],
        ["DELETE", "http://lark-agent.test/v1/persons/ou_a1/facets/999", "Bearer person-proxy-token"],
        ["POST", "http://lark-agent.test/v1/persons/ou_a1/memories", "Bearer person-proxy-token"],
        ["PATCH", "http://lark-agent.test/v1/persons/ou_a1/memories/4", "Bearer person-proxy-token"],
        ["DELETE", "http://lark-agent.test/v1/persons/ou_a1/memories/4", "Bearer person-proxy-token"],
        ["GET", "http://lark-agent.test/v1/persons/ou_a1/evolutions?limit=10", "Bearer person-proxy-token"],
        ["POST", "http://lark-agent.test/v1/persons/ou_a1/evolve", "Bearer person-proxy-token"],
        ["GET", "http://lark-agent.test/v1/persons/group-digest/settings", "Bearer person-proxy-token"],
        ["PUT", "http://lark-agent.test/v1/persons/group-digest/settings", "Bearer person-proxy-token"],
        ["POST", "http://lark-agent.test/v1/persons/group-digest/run", "Bearer person-proxy-token"]
      ]
    );
  } finally {
    config.larkAgentUrl = originalUrl;
    config.larkAgentToken = originalToken;
    globalThis.fetch = originalFetch;
    await app.close();
  }
});
