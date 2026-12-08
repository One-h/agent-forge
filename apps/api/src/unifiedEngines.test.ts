import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import Fastify from "fastify";
import { config } from "./config.js";
import { getAppSettings, migrate } from "./db.js";
import { BackgroundExecutionRegistry, type BackgroundExecutionAdapter } from "./executionAdapter.js";
import { issueRoutes } from "./routes/issues.js";

test("Forge /api/lark/engines and /api/lark/engines/defaults proxy and verify readback", async () => {
  migrate();
  const catalog: {
    defaults: {
      conversation: { engineId: string; model: string | null };
      approvalReviewer: { engineId: string; model: string | null };
      personEvolution: { engineId: string; model: string | null };
    };
    engines: Array<Record<string, unknown>>;
  } = {
    defaults: {
      conversation: { engineId: "codex", model: "gpt-6.1-terra" },
      approvalReviewer: { engineId: "codex", model: "gpt-6.1-sol" },
      personEvolution: { engineId: "codex", model: "gpt-6.1-sol" }
    },
    engines: [
      {
        id: "codex",
        label: "Codex",
        driverKind: "codex-app-server",
        models: ["gpt-6.1-terra", "gpt-6.1-sol"],
        capabilities: {
          imageInput: true, mcpServers: true, sameTurnSteer: true, nativeApproval: true,
          restrictedSandbox: true, reasoningEffort: true, sessionResume: true, structuredOutput: true
        },
        available: true,
        builtin: true
      },
      {
        id: "agy",
        label: "Antigravity CLI",
        driverKind: "acp",
        dialect: "agy",
        models: ["gemini-4-hydrogen-high"],
        capabilities: {
          imageInput: true, mcpServers: true, sameTurnSteer: false, nativeApproval: true,
          restrictedSandbox: true, reasoningEffort: true, sessionResume: true, structuredOutput: false
        },
        available: true
      }
    ]
  };
  let probed = false;
  const upstream = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", chunk => chunks.push(chunk));
    req.on("end", () => {
      if (req.method === "GET" && req.url?.startsWith("/v1/engines")) {
        probed = req.url.includes("probe=1");
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(catalog));
        return;
      }
      if (req.method === "PUT" && req.url === "/v1/engines/defaults") {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          conversation?: { engineId: string; model: string | null };
          approvalReviewer?: { engineId: string; model: string | null };
          personEvolution?: { engineId: string; model: string | null };
        };
        if (body.conversation) catalog.defaults.conversation = body.conversation;
        if (body.approvalReviewer) catalog.defaults.approvalReviewer = body.approvalReviewer;
        if (body.personEvolution) catalog.defaults.personEvolution = body.personEvolution;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(catalog));
        return;
      }
      res.writeHead(404).end();
    });
  });
  await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const address = upstream.address() as { port: number };
  const prevUrl = config.larkAgentUrl;
  const prevToken = config.larkAgentToken;
  config.larkAgentUrl = `http://127.0.0.1:${address.port}`;
  config.larkAgentToken = "fixture-token";

  const app = Fastify();
  await issueRoutes(app);
  try {
    const list = await app.inject({ url: "/api/lark/engines?probe=1" });
    assert.equal(list.statusCode, 200);
    assert.equal(probed, true);
    assert.deepEqual(list.json().engines.map((e: { id: string }) => e.id), ["codex", "agy"]);

    const updated = await app.inject({
      method: "PUT",
      url: "/api/lark/engines/defaults",
      payload: {
        conversation: { engineId: "agy", model: "gemini-4-hydrogen-high" },
        personEvolution: { engineId: "agy", model: "gemini-4-carbon-high" }
      }
    });
    assert.equal(updated.statusCode, 200);
    assert.deepEqual(updated.json().defaults.conversation, { engineId: "agy", model: "gemini-4-hydrogen-high" });
    assert.deepEqual(updated.json().defaults.personEvolution, { engineId: "agy", model: "gemini-4-carbon-high" });

    const codexUpdated = await app.inject({
      method: "PUT",
      url: "/api/lark/engines/defaults",
      payload: {
        conversation: { engineId: "codex", model: "gpt-6.2-sol" },
        approvalReviewer: { engineId: "codex", model: "gpt-6.2-terra" }
      }
    });
    assert.equal(codexUpdated.statusCode, 200);
    assert.equal(getAppSettings().larkCodexModel, "gpt-6.2-sol");
    assert.equal(getAppSettings().larkTurnAutoApprovalModel, "gpt-6.2-terra");
  } finally {
    config.larkAgentUrl = prevUrl;
    config.larkAgentToken = prevToken;
    await app.close();
    await new Promise<void>(resolve => upstream.close(() => resolve()));
  }
});

test("BackgroundExecutionRegistry registers and resolves pluggable background adapters", () => {
  const ran: number[] = [];
  const custom: BackgroundExecutionAdapter = {
    id: "agy",
    kind: "acp",
    label: "Antigravity CLI",
    checkAvailability: () => ({ ok: true, executable: "/usr/local/bin/agy" }),
    async runJob(job) { ran.push(job.id); },
    async resumeJob(job) { ran.push(job.id); },
    cleanupJobSession() {}
  };
  const reg = new BackgroundExecutionRegistry([custom]);
  assert.equal(reg.resolve("agy").label, "Antigravity CLI");
  assert.equal(reg.list()[0].availability.ok, true);
  assert.throws(() => reg.resolve("missing"), /not registered/);
});
