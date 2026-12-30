export const DEFAULT_BASE_URL: string;

export interface GikyClientOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface CreateTaskOptions {
  model: string;
  operation?: string;
  input?: Record<string, unknown>;
  webhookUrl?: string;
  idempotencyKey?: string;
}

export interface WaitOptions {
  pollIntervalMs?: number;
  timeoutMs?: number;
}

export class GikyApiError extends Error {
  status: number;
  code: string;
  body: unknown;
  constructor(message: string, opts?: { status?: number; code?: string; body?: unknown });
}

export class GikyClient {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  constructor(options?: GikyClientOptions);
  listModels(filter?: { kind?: string; query?: string }): Promise<Record<string, unknown>[]>;
  getModel(slug: string): Promise<Record<string, unknown>>;
  getBalance(): Promise<Record<string, unknown>>;
  createTask(options: CreateTaskOptions): Promise<Record<string, unknown>>;
  getTask(taskId: string): Promise<Record<string, unknown>>;
  cancelTask(taskId: string): Promise<Record<string, unknown>>;
  waitForTask(taskId: string, options?: WaitOptions): Promise<Record<string, unknown>>;
  generate(options: CreateTaskOptions, waitOptions?: WaitOptions): Promise<Record<string, unknown>>;
}

export default GikyClient;
