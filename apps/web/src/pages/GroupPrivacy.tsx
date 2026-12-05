import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronRight, CircleCheck, FolderOpen, Search, Send, ShieldCheck, Terminal } from "lucide-react";
import { InboxRecord } from "../components/InboxRecord";
import { LarkRefreshButton, LarkWorkspaceHeader } from "../components/LarkWorkspaceHeader";
import "./personalInbox.css";

type Message = { id: number; chatId: string; content: string; identity: string; category: string; status: string;
  draft: string; reason: string; error: string | null; version: number; operationJson: string | null; operationOutput: string | null };
type Snapshot = { policy: { enabled?: boolean; companyRoots: string[]; autoPublishGenerated: boolean; autoExecute: boolean; personalAccess: boolean }; messages: Message[] };
const labels: Record<string, string> = {
  pending: "等待隔离分析", reviewing: "隔离分析中", researching: "公司资料研究中", needs_owner: "等待你确认",
  executing: "单次操作执行中", operation_unknown: "请先核对操作结果", sending: "发送中", sent: "已确认发群",
  send_unknown: "请核对群消息", forwarded: "已批准转交来源 Agent", dismissed: "已手动关闭", ignored: "已静默忽略"
};

async function request<T>(route = "", method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/group-privacy${route}`, { method, headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? "请求失败");
  return value;
}

export function GroupPrivacyReview({ row, roots, busy, enabled, act }: {
  row: Message; roots: string[]; busy: boolean; enabled: boolean; act: (id: number, body: Record<string, unknown>) => void;
}) {
  const [draft, setDraft] = useState(row.draft);
  const [root, setRoot] = useState(0);
  const [argv, setArgv] = useState("[]");
  const [query, setQuery] = useState("");
  useEffect(() => setDraft(row.draft), [row.draft]);
  const decide = (action: string, fields: Record<string, unknown> = {}) => act(row.id, { action, version: row.version, ...fields });
  const personal = row.category === "personal";
  const identity = row.identity === "user" ? "本人身份" : "机器人身份";

  return <InboxRecord title={`群请求 #${row.id}`} meta={identity} preview={row.content} status={row.status} label={labels[row.status] ?? row.status}>
    <div className="inboxOriginal"><small className="muted">原消息</small><p className="personalInboxContent">{row.content}</p></div>
    {row.reason && <p className="personalInboxContent muted">{row.reason}</p>}
    {row.error && <p className="inboxWarning" role="status">{row.error}</p>}
    {row.operationJson && <p className="personalInboxContent">批准的操作：{row.operationJson}</p>}
    {row.operationOutput && <pre className="personalInboxContent">{row.operationOutput}</pre>}
    {row.status === "needs_owner" && enabled && <>
      <label className="inboxDraftLabel">审核后的群回复<textarea rows={4} value={draft} onChange={event => setDraft(event.target.value)} maxLength={4000} /></label>
      <label className="inboxDraftLabel">公司资料检索词（可选）<input value={query} maxLength={120} onChange={event => setQuery(event.target.value)} placeholder="例如：接口鉴权、订单流程" /></label>
      <div className="inboxActions">
        <button type="button" className="primaryButton" disabled={busy || !draft.trim()} onClick={() => decide("publish", { text: draft })}><Send size={15} />确认文本并发回原群</button>
        <button type="button" className="ghostButton" disabled={busy || !roots.length || personal} onClick={() => decide("research", { query })}><Search size={15} />仅研究公司资料</button>
        <button type="button" className="ghostButton" disabled={busy || personal} onClick={() => decide("forward")}><ArrowUpRight size={15} />转交来源 Agent</button>
      </div>
      <p className="muted inboxActionNote">转交沿用来源 Agent 的现有权限；后续发群仍需单独审核。</p>
      {!personal && <details className="inboxRecords">
        <summary className="inboxRecordSummary inboxConfigSummary">
          <Terminal size={16} aria-hidden="true" /><span>批准单次公司操作</span><small></small><ChevronRight size={16} className="inboxRecordChevron" aria-hidden="true" />
        </summary>
        <div className="inboxRecordBody inboxReviewControls">
          <p className="muted">仅限下列公司目录；不可访问个人文件、凭据、其他会话或网络。结果不会自动发群。</p>
          <label className="inboxDraftLabel">公司目录<select value={root} onChange={event => setRoot(Number(event.target.value))}>
            {roots.map((path, index) => <option key={path} value={index}>{path}</option>)}
          </select></label>
          <label className="inboxDraftLabel">准确的命令参数 JSON 数组<textarea rows={2} value={argv} onChange={event => setArgv(event.target.value)} placeholder={'["git","status"]'} /></label>
          <button type="button" className="ghostButton" disabled={busy || !roots.length} onClick={() => {
            try { decide("execute", { root, argv: JSON.parse(argv) }); }
            catch { window.alert("请填写有效的 JSON 命令参数数组。"); }
          }}>批准并执行上述单次操作</button>
        </div>
      </details>}
    </>}
    {["needs_owner", "operation_unknown"].includes(row.status) && <div className="inboxActions">
      <button type="button" className="ghostButton" disabled={busy} onClick={() => decide("dismiss")}><CircleCheck size={15} />关闭此请求</button>
    </div>}
    <small className="muted inboxTechnical">{row.chatId} · {row.category}</small>
  </InboxRecord>;
}

export function GroupPrivacyPage() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [roots, setRoots] = useState("");
  const [all, setAll] = useState(false);
  const load = async () => { const next = await request<Snapshot>(); setData(next); return next; };
  useEffect(() => {
    void load().then(next => setRoots(next.policy.companyRoots.join("\n"))).catch(err => setError(String(err)));
    const timer = setInterval(() => { if (!document.hidden) void load().catch(err => setError(String(err))); }, 5000);
    return () => clearInterval(timer);
  }, []);
  const perform = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); await load(); }
    catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  };
  const visible = data?.messages.filter(row => all || !["sent", "dismissed", "forwarded", "ignored"].includes(row.status)) ?? [];
  const enabled = data?.policy.enabled;
  const companyRoots = data?.policy.companyRoots ?? [];
  return <section className="pageStack personalInboxPage">
    <LarkWorkspaceHeader title="群聊隐私审批" icon={<ShieldCheck size={18} />} actions={
      <LarkRefreshButton label="刷新隐私审批" disabled={busy} onClick={() => void perform(load)} />
    } />
    {error && <p role="alert" className="inboxWarning">{error}</p>}
    <dl className="personalInboxStatus inboxStatusThree" aria-label="隐私保护状态">
      <div><dt>群聊隐私保护</dt><dd><label className="toggleRow inboxGreetingToggle">
        <input type="checkbox" role="switch" aria-label="启用群聊隐私保护" checked={enabled === true} disabled={busy || typeof enabled !== "boolean"} onChange={event => {
          const value = event.target.checked;
          void perform(async () => {
            const saved = await request<Snapshot>("", "PATCH", { enabled: value });
            if (saved.policy.enabled !== value) throw new Error("Lark Agent 未确认开关状态，请先更新服务。");
          });
        }} />
        <span className="toggleTrack" aria-hidden="true" /><span>{enabled === true ? "已开启" : enabled === false ? "未开启" : "未确认"}</span>
      </label></dd></div>
      <div><dt>个人文件与其他会话</dt><dd>{enabled === true ? "禁止读取" : "—"}</dd></div>
      <div><dt>群回复与操作</dt><dd>{enabled === true ? "人工审核" : "—"}</dd></div>
    </dl>
    {data && typeof enabled !== "boolean" && <p role="alert" className="inboxWarning">当前 Lark Agent 不支持隐私保护开关。</p>}
    {enabled === false && <p className="inboxSectionNote">保护未开启。历史审核记录保留，不会自动执行或发送。</p>}
    <details className="inboxRecords">
      <summary className="inboxRecordSummary inboxConfigSummary">
        <FolderOpen size={16} aria-hidden="true" /><span>允许研究的公司目录</span>
        <small>{data ? `${companyRoots.length} 个目录` : "—"}</small><ChevronRight size={16} className="inboxRecordChevron" aria-hidden="true" />
      </summary>
      <div className="inboxRecordBody inboxReviewControls">
        <label className="inboxDraftLabel">每行一个公司目录<textarea rows={3} value={roots} onChange={event => setRoots(event.target.value)} /></label>
        <p className="muted">仅接受实际存在的公司目录，不接受个人目录或符号链接。研究结果不会自动发群。</p>
        <button type="button" className="ghostButton" disabled={busy} onClick={() => void perform(() => request("", "PATCH", { companyRoots: roots.split("\n").map(path => path.trim()).filter(Boolean) }))}>保存公司范围</button>
      </div>
    </details>
    <section className="inboxSection" aria-labelledby="privacy-records">
      <div className="inboxSectionHeading"><h3 id="privacy-records">审核记录</h3><span className="muted">{data ? `${visible.length} 条` : "—"}</span></div>
      <div className="segmentedControl" role="group" aria-label="隐私审核筛选">
        <button type="button" className={!all ? "active" : ""} aria-pressed={!all} onClick={() => setAll(false)}>待处理</button>
        <button type="button" className={all ? "active" : ""} aria-pressed={all} onClick={() => setAll(true)}>全部记录</button>
      </div>
      <div className="inboxRecords" aria-busy={busy}>
        {!data && !error && <div className="emptyState inboxEmpty" role="status">正在加载审核记录…</div>}
        {data && !visible.length && <div className="emptyState inboxEmpty"><ShieldCheck size={20} aria-hidden="true" /><span>{all ? "暂无审核记录" : "暂无待处理请求"}</span></div>}
        {visible.map(row => <GroupPrivacyReview key={row.id} row={row} roots={companyRoots} enabled={enabled === true} busy={busy}
          act={(id, body) => void perform(() => request(`/${id}/decision`, "POST", body))} />)}
      </div>
    </section>
  </section>;
}
