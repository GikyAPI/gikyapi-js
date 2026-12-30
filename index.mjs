/**
 * Zero-dependency JavaScript / TypeScript SDK for Giky API (https://gikyapi.com/).
 * Works on Node.js 18+, Deno, Bun, Cloudflare Workers, and Vercel Edge.
 */

export const DEFAULT_BASE_URL = "https://gikyapi.com";
const TERMINAL_STATUSES = new Set(["succeeded", "completed", "failed", "canceled", "cancelled"]);

export class GikyApiError extends Error {
  constructor(message, { status = 0, code = "api_error", body = null } = {}) {
    super(message);
    this.name = "GikyApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

function makeUuid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `giky-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export class GikyClient {
  constructor({ apiKey, baseUrl = DEFAULT_BASE_URL, fetchImpl = globalThis.fetch, timeoutMs = 30000 } = {}) {
    this.apiKey = apiKey || (typeof process !== "undefined" ? process.env?.GIKY_API_KEY || process.env?.AI_API_KEY || "" : "");
    this.baseUrl = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async _request(method, path, { body, auth = true, idempotencyKey, headers = {} } = {}) {
    const reqHeaders = {
      "Accept": "application/json",
      "User-Agent": "gikyapi-js/1.0.0",
      ...headers,
    };
    if (auth) {
      if (!this.apiKey) {
        throw new GikyApiError("Missing Giky API key. Pass { apiKey } or set GIKY_API_KEY.", { status: 401, code: "missing_api_key" });
      }
      reqHeaders["Authorization"] = `Bearer ${this.apiKey}`;
    }
    if (idempotencyKey) {
      reqHeaders["Idempotency-Key"] = idempotencyKey;
    }
    let payload;
    if (body !== undefined) {
      reqHeaders["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: reqHeaders,
        body: payload,
        signal: controller?.signal,
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      if (!res.ok) {
        const msg = (data && typeof data === "object" && (data.error?.message || data.message || data.error)) || `HTTP ${res.status}`;
        const code = (data && typeof data === "object" && (data.error?.code || data.code)) || `http_${res.status}`;
        throw new GikyApiError(String(msg), { status: res.status, code, body: data });
      }
      return data;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Fetch live public catalog (no API key required). */
  async listModels({ kind, query } = {}) {
    const data = await this._request("GET", "/api/catalog", { auth: false });
    let models = Array.isArray(data?.models) ? data.models : [];
    if (kind) models = models.filter((m) => String(m.kind || "").toLowerCase() === String(kind).toLowerCase());
    if (query) {
      const q = String(query).toLowerCase();
      models = models.filter((m) => `${m.slug || ""} ${m.name || ""} ${m.summary || ""}`.toLowerCase().includes(q));
    }
    return models;
  }

  /** Inspect one model entry from live catalog (no API key required). */
  async getModel(slug) {
    const models = await this.listModels();
    const found = models.find((m) => m.slug === slug);
    if (!found) throw new GikyApiError(`Model not found: ${slug}`, { status: 404, code: "model_not_found" });
    return found;
  }

  /** Read prepaid wallet balance in USD and credits ($1 = 100 credits). */
  async getBalance() {
    return this._request("GET", "/v1/balance");
  }

  /** Submit an async generation task to POST /v1/tasks with an Idempotency-Key. */
  async createTask({ model, operation, input = {}, webhookUrl, idempotencyKey } = {}) {
    if (!model) throw new GikyApiError("model is required", { status: 400, code: "invalid_request" });
    const body = { model, input };
    if (operation) body.operation = operation;
    if (webhookUrl) body.webhook_url = webhookUrl;
    return this._request("POST", "/v1/tasks", {
      body,
      idempotencyKey: idempotencyKey || makeUuid(),
    });
  }

  /** Poll task state via GET /v1/tasks/{taskId}. */
  async getTask(taskId) {
    return this._request("GET", `/v1/tasks/${encodeURIComponent(taskId)}`);
  }

  /** Cancel an active task via POST /v1/tasks/{taskId}/cancel. */
  async cancelTask(taskId) {
    return this._request("POST", `/v1/tasks/${encodeURIComponent(taskId)}/cancel`);
  }

  /** Poll until task reaches a terminal state (succeeded, failed, canceled). */
  async waitForTask(taskId, { pollIntervalMs = 2000, timeoutMs = 300000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const task = await this.getTask(taskId);
      const status = String(task?.status || "").toLowerCase();
      if (TERMINAL_STATUSES.has(status)) return task;
      if (Date.now() >= deadline) {
        throw new GikyApiError(`Timed out waiting for task ${taskId} (last status: ${status})`, { status: 408, code: "timeout", body: task });
      }
      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }
  }

  /** Convenience helper: submit task and wait for completion. */
  async generate(params, waitOptions = {}) {
    const created = await this.createTask(params);
    const id = created?.task_id || created?.id;
    if (!id) return created;
    return this.waitForTask(id, waitOptions);
  }
}

export default GikyClient;
