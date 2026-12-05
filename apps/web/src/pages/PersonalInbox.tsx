import { useEffect, useState } from "react";
import { Inbox, Send, Pause, Play, Check } from "lucide-react";
import { OwnerMentionAssists } from "../components/OwnerMentionAssists";
import { InboxRecord } from "../components/InboxRecord";
import { LarkRefreshButton, LarkWorkspaceHeader } from "../components/LarkWorkspaceHeader";
import "./personalInbox.css";

type Message = { id: number; chatType: string; chatName: string; senderName: string; content: string; sourceTime: string;
  status: string; draft: string; summary: string; question: string; error: string | null; version: number };
type Snapshot = { status: { enabled: boolean; autoReply: boolean; busy: boolean; activatedAt: string; lastSyncAt: string;
  canSend: boolean; lastError: string | null }; messages: Message[] };
const labels: Record<string, string> = { pending: "等待分析", reviewing: "分析中", needs_owner: "需要你确认", ready: "待发送",
  awaiting_auth: "待本人发送授权", sending: "发送中", sent: "已代为回复", send_unknown: "请核对发送结果", dismissed: "已处理",
  owner_replied: "你已亲自回复" };
async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/personal-inbox${url}`, { method, headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? "请求失败");
  return value;
}
export function InboxMessage({ message, onAction, busy }: { message: Message; onAction: (message: Message, action: string, text: string) => void; busy: boolean }) {
  const [draft, setDraft] = useState(message.draft);
  useEffect(() => setDraft(message.draft), [message.id, message.draft]);
  const editable = ["needs_owner", "ready", "awaiting_auth"].includes(message.status);
  const source = message.chatType === "group" ? message.chatName || "群聊" : "个人私聊";
  return <InboxRecord title={message.senderName || source} meta={[source, message.sourceTime].filter(Boolean).join(" · ")}
    preview={message.content} status={message.status} label={labels[message.status] ?? message.status}>
    <div className="inboxOriginal"><small className="muted">原消息 #{message.id}</small><p className="personalInboxContent">{message.content}</p></div>
    {message.summary && <p className="muted personalInboxContent">{message.summary}</p>}
    {message.question && <p className="inboxQuestion">{message.question}</p>}
    {message.error && <p role="status" className="inboxWarning">{message.error}</p>}
    {editable ? <><label className="inboxDraftLabel">回复草稿<textarea value={draft} onChange={event => setDraft(event.target.value)} maxLength={2000} rows={3} /></label>
      <div className="inboxActions"><button type="button" className="primaryButton" disabled={busy || !draft.trim()} onClick={() => onAction(message, "send", draft)}><Send size={15} aria-hidden="true" />确认以我身份回复</button>
        <button type="button" className="ghostButton" disabled={busy} onClick={() => onAction(message, "dismiss", "")}><Check size={15} aria-hidden="true" />标记已处理</button></div>
      <p className="muted inboxActionNote">发送会注明“小龙的助手龙小祝代为回复”，并先检查你是否已经亲自回复。</p></>
      : message.draft && <p className="personalInboxContent">回复：{message.draft}</p>}
  </InboxRecord>;
}
export function PersonalInboxPage() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("attention");
  const load = async () => { setSnapshot(await request<Snapshot>("")); setLoadError(""); };
  useEffect(() => {
    const poll = () => void load().catch(error => setLoadError(String(error)));
    poll();
    const timer = window.setInterval(() => { if (!document.hidden) poll(); }, 10_000);
    return () => window.clearInterval(timer);
  }, []);
  const perform = async (action: () => Promise<unknown>) => {
    setBusy(true); setError(""); try { await action(); await load(); } catch (error) { setError(String(error)); } finally { setBusy(false); }
  };
  const status = snapshot?.status;
  const pending = snapshot?.messages.filter(message => !["sent", "dismissed", "owner_replied"].includes(message.status)) ?? [];
  const messages = filter === "all" ? snapshot?.messages ?? [] : pending;
  return <section className="pageStack personalInboxPage">
    <LarkWorkspaceHeader title="个人收件箱" icon={<Inbox size={18} />} actions={<>
      <LarkRefreshButton label="立即同步" disabled={busy || !status} onClick={() => void perform(() => request("/sync", "POST", {}))} />
      <button className={status?.enabled ? "ghostButton" : "primaryButton"} type="button" disabled={busy || !status} onClick={() => void perform(() => request("", "PATCH", { enabled: !status?.enabled }))}>{status?.enabled ? <Pause size={16} /> : <Play size={16} />}{status?.enabled ? "暂停接收" : "开启接收"}</button>
    </>} />
    {error && <p role="alert" className="inboxWarning">{error}</p>}
    {loadError && <p role="alert" className="inboxWarning">个人消息加载失败：{loadError}</p>}
    <dl className="personalInboxStatus" aria-label="收件箱状态">
      <div><dt>消息接收</dt><dd><span className={`badge ${status?.busy ? "running" : status?.enabled ? "done" : "neutral"}`}>
        {status ? status.enabled ? status.busy ? "同步中" : "已开启" : "未开启" : "待载入"}</span></dd></div>
      <div><dt>本人发送授权</dt><dd><span className={`badge ${status?.canSend ? "done" : status ? "stale" : "neutral"}`}>
        {status ? status.canSend ? "已就绪" : "待授权" : "待载入"}</span></dd></div>
      <div><dt>最近同步</dt><dd>{status?.lastSyncAt ? <time dateTime={status.lastSyncAt}>{new Date(status.lastSyncAt).toLocaleString("zh-CN")}</time> : "—"}</dd></div>
      <div><dt>自动回复普通问候</dt><dd><label className="toggleRow inboxGreetingToggle">
        <input aria-label="自动回复普通问候" type="checkbox" role="switch" checked={status?.autoReply === true} disabled={busy || !status}
          onChange={event => void perform(() => request("", "PATCH", { autoReply: event.target.checked }))} />
        <span className="toggleTrack" aria-hidden="true" /><span>{status ? status.autoReply ? "已开启" : "已关闭" : "待载入"}</span>
      </label></dd></div>
    </dl>
    {status?.lastError && <p role="alert" className="inboxWarning">同步异常：{status.lastError}</p>}
    <section className="inboxSection" aria-labelledby="personal-messages">
      <div className="inboxSectionHeading"><h3 id="personal-messages">个人消息</h3><span className="muted">{snapshot ? `${messages.length} 条` : "—"}</span></div>
      <div className="segmentedControl" role="group" aria-label="个人消息筛选">
        <button type="button" className={filter === "attention" ? "active" : ""} aria-pressed={filter === "attention"} onClick={() => setFilter("attention")}>待处理</button>
        <button type="button" className={filter === "all" ? "active" : ""} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>全部记录</button>
      </div>
      <div className="inboxRecords">
        {!snapshot && !loadError && <div className="emptyState inboxEmpty" role="status">正在加载个人消息…</div>}
        {!snapshot && loadError && <div className="emptyState inboxEmpty"><button type="button" className="ghostButton" disabled={busy} onClick={() => void perform(load)}>重试加载</button></div>}
        {snapshot && !messages.length && <div className="emptyState inboxEmpty">
          <Inbox size={20} aria-hidden="true" /><span>{filter === "all" ? "暂无消息记录" : status?.enabled ? "暂无待处理消息" : "收件箱未开启"}</span>
        </div>}
        {messages.map(message => <InboxMessage key={message.id} message={message} busy={busy} onAction={(message, action, text) => void perform(() => request(`/${message.id}/decision`, "POST", { action, text, version: message.version }))} />)}
      </div>
    </section>
    <OwnerMentionAssists />
  </section>;
}
