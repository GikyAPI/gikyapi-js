import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { GikyClient, GikyApiError } from "./index.mjs";

test("GikyClient lists models, submits idempotent task, and polls until succeeded", async () => {
  let polls = 0;
  let seenIdem = null;
  let seenAuth = null;
  const server = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/catalog" && req.method === "GET") {
      res.end(JSON.stringify({ models: [{ slug: "seedance-2-0-fast", kind: "video", name: "Seedance 2.0 Fast" }] }));
      return;
    }
    if (req.url === "/v1/tasks" && req.method === "POST") {
      seenIdem = req.headers["idempotency-key"];
      seenAuth = req.headers["authorization"];
      res.end(JSON.stringify({ task_id: "tsk_123", status: "queued" }));
      return;
    }
    if (req.url === "/v1/tasks/tsk_123" && req.method === "GET") {
      polls += 1;
      res.end(JSON.stringify({ task_id: "tsk_123", status: polls >= 2 ? "succeeded" : "running", outputs: ["https://cdn.example/out.mp4"] }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "not_found" }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const client = new GikyClient({ apiKey: "gk_test_123", baseUrl: `http://127.0.0.1:${port}` });
    const models = await client.listModels({ kind: "video" });
    assert.equal(models.length, 1);
    assert.equal(models[0].slug, "seedance-2-0-fast");
    const result = await client.generate(
      { model: "seedance-2-0-fast", operation: "text-to-video", input: { prompt: "waves" } },
      { pollIntervalMs: 10, timeoutMs: 2000 },
    );
    assert.equal(seenAuth, "Bearer gk_test_123");
    assert.ok(seenIdem);
    assert.equal(result.status, "succeeded");
  } finally {
    server.close();
  }
});

test("GikyClient throws GikyApiError when key is missing on authenticated call", async () => {
  const client = new GikyClient({ apiKey: "" });
  await assert.rejects(() => client.getBalance(), GikyApiError);
});
