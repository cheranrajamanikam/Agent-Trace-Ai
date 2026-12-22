/**
 * FailTape TypeScript/Node SDK (zero runtime dependencies).
 * Mirrors the Python SDK: redaction, TapeRecorder, offline TapePlayer rerun,
 * First Wrong Turn diff, and bounded batch trace ingestion.
 */

export const REDACTED_VALUE = '[REDACTED]';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwd',
  'secret',
  'client_secret',
  'api_key',
  'apikey',
  'x-api-key',
  'token',
  'access_token',
  'refresh_token',
  'authorization',
  'cookie',
  'private_key',
]);

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\b(bearer\s+)[A-Za-z0-9._\-+/=]{8,}/gi, '$1[REDACTED]'],
  [/\bsk-[A-Za-z0-9_-]{12,}\b/g, REDACTED_VALUE],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, REDACTED_VALUE],
  [/\b(?:ft_live_|at_live_)[A-Za-z0-9_-]{16,}\b/g, REDACTED_VALUE],
  [/\bghp_[A-Za-z0-9]{20,}\b/g, REDACTED_VALUE],
];

export function redactData(value: unknown, extraKeys: string[] = [], depth = 0): unknown {
  if (depth > 20) return '[REDACTED_MAX_DEPTH]';
  if (typeof value === 'string') {
    return SECRET_PATTERNS.reduce((acc, [pat, rep]) => acc.replace(pat, rep), value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactData(item, extraKeys, depth + 1));
  }
  if (value && typeof value === 'object') {
    const keys = new Set([...SENSITIVE_KEYS, ...extraKeys.map((k) => k.toLowerCase())]);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = keys.has(k.toLowerCase()) ? REDACTED_VALUE : redactData(v, extraKeys, depth + 1);
    }
    return out;
  }
  return value;
}

export interface TapeStep {
  index: number;
  kind: 'model' | 'tool' | 'function';
  name: string;
  request: unknown;
  response: unknown;
  error_type?: string | null;
  error_message?: string | null;
  duration_ms: number;
  cost_usd?: number;
  timestamp: string;
}

export interface Tape {
  schema_version: '1.0';
  tape_id: string;
  agent_name: string;
  status: 'success' | 'error' | 'timeout';
  input: unknown;
  output: unknown;
  steps: TapeStep[];
  total_duration_ms: number;
  total_cost_usd: number;
  created_at: string;
}

export class TapeMismatchError extends Error {
  constructor(
    message: string,
    public readonly stepIndex: number,
    public readonly expected: unknown,
    public readonly actual: unknown,
  ) {
    super(message);
    this.name = 'TapeMismatchError';
  }
}

export class TapeRecorder {
  public readonly steps: TapeStep[] = [];
  private readonly createdAt = new Date().toISOString();
  private readonly tapeId = crypto.randomUUID();

  constructor(
    public readonly agentName: string,
    private readonly input: unknown = null,
    private readonly extraRedactionKeys: string[] = [],
  ) {}

  async call<T>(
    kind: TapeStep['kind'],
    name: string,
    request: unknown,
    fn: () => Promise<T> | T,
    costUsd = 0,
  ): Promise<T> {
    const t0 = performance.now();
    const safeReq = redactData(request, this.extraRedactionKeys);
    try {
      const result = await fn();
      this.steps.push({
        index: this.steps.length,
        kind,
        name,
        request: safeReq,
        response: redactData(result, this.extraRedactionKeys),
        duration_ms: Math.round((performance.now() - t0) * 1000) / 1000,
        cost_usd: costUsd,
        timestamp: new Date().toISOString(),
      });
      return result;
    } catch (err) {
      this.steps.push({
        index: this.steps.length,
        kind,
        name,
        request: safeReq,
        response: null,
        error_type: err instanceof Error ? err.name : 'Error',
        error_message: String(redactData(err instanceof Error ? err.message : String(err))),
        duration_ms: Math.round((performance.now() - t0) * 1000) / 1000,
        cost_usd: costUsd,
        timestamp: new Date().toISOString(),
      });
      throw err;
    }
  }

  finish(output: unknown = null, status: Tape['status'] = 'success'): Tape {
    return {
      schema_version: '1.0',
      tape_id: this.tapeId,
      agent_name: this.agentName,
      status,
      input: redactData(this.input, this.extraRedactionKeys),
      output: redactData(output, this.extraRedactionKeys),
      steps: this.steps,
      total_duration_ms: Math.round(this.steps.reduce((s, x) => s + x.duration_ms, 0) * 1000) / 1000,
      total_cost_usd: Math.round(this.steps.reduce((s, x) => s + (x.cost_usd || 0), 0) * 1e6) / 1e6,
      created_at: this.createdAt,
    };
  }
}

export class TapePlayer {
  private cursor = 0;
  public stepsReplayed = 0;

  constructor(
    public readonly tape: Tape,
    private readonly strictArgs = true,
  ) {}

  call(kind: TapeStep['kind'], name: string, request: unknown): unknown {
    const idx = this.cursor++;
    if (idx >= this.tape.steps.length) {
      throw new TapeMismatchError(`Unexpected call at step ${idx}: ${kind}:${name}`, idx, null, { kind, name, request });
    }
    const step = this.tape.steps[idx];
    if (step.kind !== kind || step.name !== name) {
      throw new TapeMismatchError(
        `Step ${idx} mismatch: expected ${step.kind}:${step.name}, got ${kind}:${name}`,
        idx,
        step,
        { kind, name, request },
      );
    }
    if (this.strictArgs && JSON.stringify(step.request) !== JSON.stringify(request)) {
      throw new TapeMismatchError(
        `Step ${idx} (${kind}:${name}) request arguments diverged`,
        idx,
        step.request,
        request,
      );
    }
    this.stepsReplayed++;
    if (step.error_type) {
      throw new Error(`Replayed error ${step.error_type}: ${step.error_message || ''}`);
    }
    return step.response;
  }

  verifyComplete(): void {
    if (this.cursor < this.tape.steps.length) {
      throw new TapeMismatchError(
        `Agent stopped early at step ${this.cursor}`,
        this.cursor,
        this.tape.steps[this.cursor],
        null,
      );
    }
  }
}

export function findFirstWrongTurn(goodSteps: TapeStep[], badSteps: TapeStep[]) {
  const maxLen = Math.max(goodSteps.length, badSteps.length);
  for (let i = 0; i < maxLen; i++) {
    const g = goodSteps[i];
    const b = badSteps[i];
    if (!g) return { found: true, step_index: i, divergence_kind: 'extra_step', bad_step: b };
    if (!b) return { found: true, step_index: i, divergence_kind: 'missing_step', good_step: g };
    if (g.kind !== b.kind || g.name !== b.name) {
      return { found: true, step_index: i, divergence_kind: 'different_step', good_step: g, bad_step: b };
    }
    if (JSON.stringify(g.request) !== JSON.stringify(b.request)) {
      return { found: true, step_index: i, divergence_kind: 'request_mismatch', good_step: g, bad_step: b };
    }
    if (JSON.stringify(g.response) !== JSON.stringify(b.response)) {
      return { found: true, step_index: i, divergence_kind: 'response_mismatch', good_step: g, bad_step: b };
    }
  }
  return { found: false, step_index: null, divergence_kind: 'none' };
}

export class FailTape {
  private readonly endpoint: string;
  private readonly apiKey: string;
  private readonly projectId?: string;
  private readonly extraRedactionKeys: string[];

  constructor(options: { apiKey: string; endpoint?: string; projectId?: string; redactionKeys?: string[] }) {
    this.apiKey = options.apiKey;
    this.endpoint = (options.endpoint || 'http://127.0.0.1:8000').replace(/\/$/, '');
    this.projectId = options.projectId;
    this.extraRedactionKeys = options.redactionKeys || [];
  }

  async uploadTape(tape: Tape, traceId?: string): Promise<Response | null> {
    try {
      return await fetch(`${this.endpoint}/api/v1/tapes/ingest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.apiKey,
        },
        body: JSON.stringify({
          project_id: this.projectId,
          trace_id: traceId,
          tape: redactData(tape, this.extraRedactionKeys),
        }),
      });
    } catch {
      return null; // Never crash host agent on telemetry failure
    }
  }
}
