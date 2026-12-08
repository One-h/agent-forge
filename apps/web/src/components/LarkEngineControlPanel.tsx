import { useEffect, useId, useState } from "react";
import { RefreshCw, Save, Stethoscope } from "lucide-react";
import { api, type LarkAdapterCapabilities, type LarkEngineCatalogEntry, type LarkEnginesCatalog } from "../api";

const capabilityLabels: Array<[keyof LarkAdapterCapabilities, string]> = [
  ["imageInput", "图片输入"],
  ["mcpServers", "MCP 工具"],
  ["sameTurnSteer", "同轮插话"],
  ["nativeApproval", "原生审批"],
  ["restrictedSandbox", "非可信沙箱"],
  ["reasoningEffort", "思考等级"],
  ["sessionResume", "会话恢复"],
  ["structuredOutput", "结构化输出"]
];

const driverLabels: Record<LarkEngineCatalogEntry["driverKind"], string> = {
  "codex-app-server": "Codex 原生 App Server",
  "acp": "ACP 通用协议",
  "claude-native": "Claude 原生 CLI",
  "cli-stream": "CLI 流式驱动"
};

function parseError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { message?: unknown };
    if (typeof parsed.message === "string") return parsed.message;
  } catch { /* Plain text error. */ }
  return err.message || fallback;
}

interface LarkEngineControlPanelProps {
  refreshSignal?: number;
  onDefaultsSaved?: () => void;
}

export function LarkEngineControlPanel({ refreshSignal = 0, onDefaultsSaved }: LarkEngineControlPanelProps = {}) {
  const convModelListId = useId();
  const revModelListId = useId();
  const evoModelListId = useId();
  const [catalog, setCatalog] = useState<LarkEnginesCatalog | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [loading, setLoading] = useState(true);
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [convEngine, setConvEngine] = useState("codex");
  const [convModel, setConvModel] = useState("");
  const [revEngine, setRevEngine] = useState("codex");
  const [revModel, setRevModel] = useState("");
  const [evoEngine, setEvoEngine] = useState("codex");
  const [evoModel, setEvoModel] = useState("");

  function applyCatalog(next: LarkEnginesCatalog) {
    setCatalog(next);
    setConvEngine(next.defaults.conversation.engineId);
    setConvModel(next.defaults.conversation.model ?? "");
    setRevEngine(next.defaults.approvalReviewer.engineId);
    setRevModel(next.defaults.approvalReviewer.model ?? "");
    const evo = next.defaults.personEvolution ?? next.defaults.conversation;
    setEvoEngine(evo.engineId);
    setEvoModel(evo.model ?? "");
  }

  async function load(probe = false) {
    if (probe) setProbing(true);
    else setLoading(true);
    setError("");
    setUnsupported(false);
    try {
      applyCatalog(await api.larkEngines(probe));
      if (probe) setNotice("已完成全部已注册 CLI 引擎实时探测。");
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode;
      if (status === 404) {
        setUnsupported(true);
      } else {
        setError(parseError(err, "未能读取统一引擎目录。"));
      }
    } finally {
      setLoading(false);
      setProbing(false);
    }
  }

  useEffect(() => { void load(false); }, [refreshSignal]);

  if (unsupported) {
    return (
      <div className="panel">
        <h3>统一多 CLI 引擎</h3>
        <p className="subtle">当前连接的 Lark Agent 尚未升级至统一引擎目录（<code>/v1/engines</code>），下方仍可正常管理 Codex 默认模型。</p>
      </div>
    );
  }

  const selectedConvEntry = catalog?.engines.find(entry => entry.id === convEngine);
  const selectedRevEntry = catalog?.engines.find(entry => entry.id === revEngine);
  const selectedEvoEntry = catalog?.engines.find(entry => entry.id === evoEngine);
  const reviewerEngines = catalog?.engines.filter(entry => entry.capabilities.structuredOutput) ?? [];
  const hasPersonEvolutionConfig = Boolean(catalog?.defaults.personEvolution);

  const convDirty = Boolean(catalog && (
    convEngine !== catalog.defaults.conversation.engineId
    || (convModel.trim() || null) !== catalog.defaults.conversation.model
  ));
  const revDirty = Boolean(catalog && (
    revEngine !== catalog.defaults.approvalReviewer.engineId
    || (revModel.trim() || null) !== catalog.defaults.approvalReviewer.model
  ));
  const evoDirty = Boolean(catalog?.defaults.personEvolution && (
    evoEngine !== catalog.defaults.personEvolution.engineId
    || (evoModel.trim() || null) !== catalog.defaults.personEvolution.model
  ));

  async function saveDefaults() {
    if (!catalog || saving || (!convDirty && !revDirty && !evoDirty)) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const next = await api.updateLarkEngineDefaults({
        ...(convDirty ? { conversation: { engineId: convEngine, model: convModel.trim() || null } } : {}),
        ...(revDirty ? { approvalReviewer: { engineId: revEngine, model: revModel.trim() || null } } : {}),
        ...(evoDirty ? { personEvolution: { engineId: evoEngine, model: evoModel.trim() || null } } : {})
      });
      applyCatalog(next);
      setNotice("全局默认引擎设置已保存并回读确认。未单独覆写的群聊与私聊将自动生效。");
      onDefaultsSaved?.();
    } catch (err) {
      setError(parseError(err, "保存全局默认引擎失败，请刷新后核对。"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel" aria-label="统一多 CLI 引擎控制面">
      <div className="sectionHeader compact">
        <div>
          <h3>统一多 CLI 引擎与全局默认</h3>
          <p className="subtle">所有已注册 CLI 共享同一套 L4 上下文/人设、L3 MCP 工具与 L2 通用能力（图片输入、结构化输出、思考等级、同会话插话）；配置全局默认引擎后，未单独覆写的会话自动继承。</p>
        </div>
        <div className="inlineActions">
          <button type="button" className="ghostButton" disabled={loading || probing || saving} onClick={() => void load(true)}>
            <Stethoscope size={15} /> {probing ? "探测中…" : "实时探测"}
          </button>
          <button type="button" className="ghostButton" disabled={loading || probing || saving} onClick={() => void load(false)} aria-label="刷新引擎目录" title="刷新引擎目录">
            <RefreshCw className={loading ? "spin" : undefined} size={15} />
          </button>
        </div>
      </div>

      {error && <div className="error" role="alert">{error}</div>}
      {notice && <div className="notice" role="status">{notice}</div>}

      {loading && !catalog ? <p className="muted" role="status">正在读取已注册 CLI 引擎…</p> : catalog && (
        <>
          <div className="settingsField">
            <label htmlFor="globalConversationEngine">全局默认会话引擎</label>
            <div className="inlineControl larkModelControl">
              <select id="globalConversationEngine" disabled={saving} value={convEngine} onChange={event => {
                setConvEngine(event.target.value);
                setConvModel("");
                setNotice("");
              }}>
                {catalog.engines.map(entry => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}（{driverLabels[entry.driverKind]}）{entry.available ? "" : " · 不可用"}
                  </option>
                ))}
              </select>
              <input
                aria-label="全局默认会话模型"
                list={convModelListId}
                maxLength={120}
                disabled={saving}
                value={convModel}
                placeholder="留空使用引擎默认模型"
                onChange={event => { setConvModel(event.target.value); setNotice(""); }}
              />
              <datalist id={convModelListId}>
                {(selectedConvEntry?.models ?? []).map(id => <option key={id} value={id} />)}
              </datalist>
            </div>
          </div>

          <div className="settingsField">
            <label htmlFor="globalApprovalReviewerEngine">自动审批审校引擎（需支持结构化输出）</label>
            <div className="inlineControl larkModelControl">
              <select id="globalApprovalReviewerEngine" disabled={saving} value={revEngine} onChange={event => {
                setRevEngine(event.target.value);
                setRevModel("");
                setNotice("");
              }}>
                {reviewerEngines.map(entry => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}（{driverLabels[entry.driverKind]}）
                  </option>
                ))}
              </select>
              <input
                aria-label="自动审批审校模型"
                list={revModelListId}
                maxLength={120}
                disabled={saving}
                value={revModel}
                placeholder="留空使用默认审校模型"
                onChange={event => { setRevModel(event.target.value); setNotice(""); }}
              />
              <datalist id={revModelListId}>
                {(selectedRevEntry?.models ?? []).map(id => <option key={id} value={id} />)}
              </datalist>
            </div>
          </div>

          {hasPersonEvolutionConfig && (
            <div className="settingsField">
              <label htmlFor="globalPersonEvolutionEngine">人物认知演进引擎（需支持结构化输出）</label>
              <div className="inlineControl larkModelControl">
                <select id="globalPersonEvolutionEngine" disabled={saving} value={evoEngine} onChange={event => {
                  setEvoEngine(event.target.value);
                  setEvoModel("");
                  setNotice("");
                }}>
                  {reviewerEngines.map(entry => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}（{driverLabels[entry.driverKind]}）
                    </option>
                  ))}
                </select>
                <input
                  aria-label="人物认知演进模型"
                  list={evoModelListId}
                  maxLength={120}
                  disabled={saving}
                  value={evoModel}
                  placeholder="留空使用该引擎默认模型"
                  onChange={event => { setEvoModel(event.target.value); setNotice(""); }}
                />
                <datalist id={evoModelListId}>
                  {(selectedEvoEntry?.models ?? []).map(id => <option key={id} value={id} />)}
                </datalist>
              </div>
            </div>
          )}

          <div className="inlineActions">
            <button type="button" className="primaryButton" disabled={saving || (!convDirty && !revDirty && !evoDirty)} onClick={() => void saveDefaults()}>
              <Save size={15} /> 保存全局引擎配置
            </button>
          </div>

          <div className="settingsField" style={{ marginTop: "16px" }}>
            <label>已注册 CLI 能力矩阵（{catalog.engines.length} 个引擎）</label>
            <div style={{ display: "grid", gap: "10px", marginTop: "8px" }}>
              {catalog.engines.map(entry => (
                <div key={entry.id} style={{ border: "1px solid var(--border, #d8d5cc)", borderRadius: "10px", padding: "12px 14px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <div>
                      <strong>{entry.label}</strong>{" "}
                      <span className="mono" style={{ opacity: 0.75 }}>({entry.id})</span>{" "}
                      <span className="subtle">· {driverLabels[entry.driverKind]}{entry.dialect ? ` / 方言:${entry.dialect}` : ""}</span>
                    </div>
                    <span className={`badge ${entry.available ? "done" : "failed"}`}>
                      {entry.available ? (entry.probe?.version ? `就绪 v${entry.probe.version}` : "可用") : "不可用"}
                    </span>
                  </div>
                  {(entry.probe?.detail || entry.detail) && (
                    <p className="subtle" style={{ margin: "4px 0 0" }}>{entry.probe?.detail || entry.detail}</p>
                  )}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "8px" }}>
                    {capabilityLabels.map(([key, label]) => {
                      const supported = entry.capabilities[key];
                      const mode = entry.capabilityModes?.[key];
                      const isL2 = supported && mode === "l2-universal";
                      const title = supported
                        ? (isL2 ? "由 L2 通用能力层统一提供，无需依赖该 CLI 原生协议字段" : "由该 CLI 原生协议直接提供")
                        : (key === "restrictedSandbox" || key === "nativeApproval"
                          ? "需为该引擎配置独立受限启动器（RESTRICTED_LAUNCHER）后启用"
                          : "当前引擎未声明此能力");
                      return (
                        <span
                          key={key}
                          title={title}
                          className={`badge ${supported ? "done" : "blocked"}`}
                          style={{ opacity: supported ? 1 : 0.55 }}
                        >
                          {supported ? "✓" : "–"} {label}{isL2 ? " · L2" : ""}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
