import { cleanupCodexJobSession, resumeCodexJob, runCodexJob } from "./codexRunner.js";
import { resolveCodexExecutable } from "./codexExecutable.js";
import type { RepairJobRow } from "./db.js";

export type BackgroundEngineKind = "codex-app-server" | "acp" | "claude-native";

export interface BackgroundExecutionAdapter {
  readonly id: string;
  readonly kind: BackgroundEngineKind;
  readonly label: string;
  checkAvailability(): { ok: boolean; executable?: string; detail?: string };
  runJob(job: RepairJobRow): Promise<void>;
  resumeJob(job: RepairJobRow): Promise<void>;
  cleanupJobSession(job: RepairJobRow): void;
}

export const codexBackgroundAdapter: BackgroundExecutionAdapter = {
  id: "codex",
  kind: "codex-app-server",
  label: "Codex",
  checkAvailability() {
    try {
      return { ok: true, executable: resolveCodexExecutable() };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  },
  runJob: (job) => runCodexJob(job),
  resumeJob: (job) => resumeCodexJob(job),
  cleanupJobSession: (job) => cleanupCodexJobSession(job)
};

export class BackgroundExecutionRegistry {
  private readonly adapters = new Map<string, BackgroundExecutionAdapter>();

  constructor(initial: readonly BackgroundExecutionAdapter[] = [codexBackgroundAdapter]) {
    for (const adapter of initial) this.register(adapter);
  }

  register(adapter: BackgroundExecutionAdapter): void {
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(adapter.id)) {
      throw new Error(`Invalid background adapter ID: ${adapter.id}`);
    }
    this.adapters.set(adapter.id, adapter);
  }

  resolve(id = "codex"): BackgroundExecutionAdapter {
    const adapter = this.adapters.get(id);
    if (!adapter) throw new Error(`Background execution adapter is not registered: ${id}`);
    return adapter;
  }

  list(): Array<{ id: string; kind: BackgroundEngineKind; label: string; availability: ReturnType<BackgroundExecutionAdapter["checkAvailability"]> }> {
    return [...this.adapters.values()].map(adapter => ({
      id: adapter.id,
      kind: adapter.kind,
      label: adapter.label,
      availability: adapter.checkAvailability()
    }));
  }
}

export const backgroundExecutionRegistry = new BackgroundExecutionRegistry();

export function resolveBackgroundExecutionAdapter(engineId?: string | null): BackgroundExecutionAdapter {
  const configured = engineId?.trim() || process.env.FORGE_BACKGROUND_ENGINE?.trim() || "codex";
  return backgroundExecutionRegistry.resolve(configured);
}
