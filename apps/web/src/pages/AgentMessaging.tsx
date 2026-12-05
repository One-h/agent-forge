import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Mail, Route, Send, X } from "lucide-react";
import { InboxRecord } from "../components/InboxRecord";
import { LarkRefreshButton, LarkWorkspaceHeader } from "../components/LarkWorkspaceHeader";
import "./personalInbox.css";

type Outreach = { id: string; sourceThreadId: string; sourceLabel: string; recipientId: string; identity: string; chatId: string; status: string; text: string; error: string | null };
type Reply = { id: number; payload: string; candidates: string; outreachId: string | null; status: string; error: string | null; version: number };
type Snapshot = { outreaches: Outreach[]; replies: Reply[] };
const labels: Record<string, string> = {
  open: "等待同事回复", closed: "任务已关闭", sending: "发送中", send_unknown: "请核对发送结果",
  queued: "等待投递", waiting_source: "等待原 Agent 领取", claimed: "原 Agent 已领取，待确认", delivering: "投递中",
  delivered: "已送回原会话", needs_owner: "请确认所属任务", delivery_unknown: "请核对原会话", dismissed: "已忽略"
};

async function request<T>(route = "", body?: unknown): Promise<T> {
  const response = await fetch(`/api/agent-messaging${route}`, { method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? "请求失败");
  return value;
}

export function AgentReplyRecord({ reply, outreaches, busy, perform }: {
  reply: Reply; outreaches: Outreach[]; busy: boolean; perform: (action: () => Promise<unknown>) => void;
}) {
  const [selected, setSelected] = useState(reply.outreachId ?? "");
  const message = JSON.parse(reply.payload) as { senderName: string; content: string; chatName: string };
  const ids = JSON.parse(reply.candidates) as string[];
  const candidates = outreaches.filter(row => ids.includes(row.id) && row.status === "open");
  const editable = ["needs_owner", "waiting_source", "delivery_unknown"].includes(reply.status);
  const target = outreaches.find(row => row.id === reply.outreachId);
  return <InboxRecord title={message.senderName || `回复 #${reply.id}`} meta={message.chatName || `回复 #${reply.id}`}
    preview={message.content} status={reply.status} label={labels[reply.status] ?? reply.status}>
    <div className="inboxOriginal"><small className="muted">同事回复</small><p className="personalInboxContent">{message.content}</p></div>
    {target && <p className="personalInboxContent">所属任务：{target.sourceLabel} · <a className="inlineLink" href={`codex://threads/${target.sourceThreadId}`}>打开来源会话<ArrowUpRight size={14} aria-hidden="true" /></a></p>}
    {reply.error && <p className="inboxWarning" role="status">{reply.error}</p>}
    {editable && <>
      <label className="inboxDraftLabel">归属任务<select value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">请选择任务</option>
        {candidates.map(row => <option key={row.id} value={row.id}>{row.sourceLabel} · {row.sourceThreadId.slice(0, 8)} · {row.text.slice(0, 50)}</option>)}
      </select></label>
      <div className="inboxActions">
        <button type="button" className="primaryButton" disabled={busy || !selected} onClick={() => perform(() => request(`/${reply.id}/decision`, { action: "assign", outreachId: selected, version: reply.version }))}>
          <Check size={15} aria-hidden="true" />{reply.status === "delivery_unknown" ? "确认需要重新投递" : "确认归属并投递"}
        </button>
        <button type="button" className="ghostButton" disabled={busy} onClick={() => perform(() => request(`/${reply.id}/decision`, { action: "dismiss", version: reply.version }))}><X size={15} aria-hidden="true" />忽略</button>
      </div>
    </>}
  </InboxRecord>;
}

export function AgentMessagingPage() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const load = async () => setData(await request<Snapshot>());
  useEffect(() => {
    const poll = () => void load().catch(err => setError(String(err)));
    poll();
    const timer = setInterval(() => { if (!document.hidden) poll(); }, 5000);
    return () => clearInterval(timer);
  }, []);
  const perform = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); await load(); }
    catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  };
  const outreaches = data?.outreaches ?? [];
  const replies = data?.replies.filter(row => all || !["delivered", "dismissed"].includes(row.status)) ?? [];
  return <section className="pageStack personalInboxPage">
    <LarkWorkspaceHeader title="Agent 消息路由" icon={<Route size={18} />} actions={
      <LarkRefreshButton label="刷新消息路由" disabled={busy} onClick={() => void perform(load)} />
    } />
    {error && <p role="alert" className="inboxWarning">{error}</p>}
    <dl className="personalInboxStatus inboxStatusThree" aria-label="消息路由状态">
      <div><dt>进行中的协作</dt><dd>{data ? outreaches.filter(row => row.status === "open").length : "—"}</dd></div>
      <div><dt>待确认归属</dt><dd>{data ? data.replies.filter(row => row.status === "needs_owner").length : "—"}</dd></div>
      <div><dt>已送回原会话</dt><dd>{data ? data.replies.filter(row => row.status === "delivered").length : "—"}</dd></div>
    </dl>
    <section className="inboxSection" aria-labelledby="routed-replies">
      <div className="inboxSectionHeading"><h3 id="routed-replies">收到的回复</h3><span className="muted">{data ? `${replies.length} 条` : "—"}</span></div>
      <div className="segmentedControl" role="group" aria-label="协作回复筛选">
        <button type="button" className={!all ? "active" : ""} aria-pressed={!all} onClick={() => setAll(false)}>待处理</button>
        <button type="button" className={all ? "active" : ""} aria-pressed={all} onClick={() => setAll(true)}>全部记录</button>
      </div>
      <div className="inboxRecords" aria-busy={busy}>
        {!data && !error && <div className="emptyState inboxEmpty" role="status">正在加载同事回复…</div>}
        {data && !replies.length && <div className="emptyState inboxEmpty"><Mail size={20} aria-hidden="true" /><span>{all ? "暂无同事回复" : "暂无待处理回复"}</span></div>}
        {replies.map(reply => <AgentReplyRecord key={reply.id} reply={reply} outreaches={outreaches} busy={busy} perform={action => void perform(action)} />)}
      </div>
    </section>
    <section className="inboxSection" aria-labelledby="outreach-records">
      <div className="inboxSectionHeading"><h3 id="outreach-records">发出的协作请求</h3><span className="muted">{data ? `${outreaches.length} 条` : "—"}</span></div>
      <div className="inboxRecords">
        {!data && !error && <div className="emptyState inboxEmpty" role="status">正在加载协作请求…</div>}
        {data && !outreaches.length && <div className="emptyState inboxEmpty"><Send size={20} aria-hidden="true" /><span>暂无已发送的协作请求</span></div>}
        {outreaches.map(row => <InboxRecord key={row.id} title={row.sourceLabel} meta={row.identity === "user" ? "本人身份" : "机器人身份"}
          preview={row.text} status={row.status} label={labels[row.status] ?? row.status}>
          <p className="personalInboxContent">{row.text}</p>
          {row.error && <p className="inboxWarning" role="status">{row.error}</p>}
          <small className="muted inboxTechnical">{row.recipientId} · 来源 {row.sourceThreadId}</small>
          {row.status === "open" && <div className="inboxActions"><button type="button" className="ghostButton" disabled={busy}
            onClick={() => void perform(() => request(`/outreach/${row.id}/close`, {}))}><X size={15} aria-hidden="true" />关闭协作请求</button></div>}
        </InboxRecord>)}
      </div>
    </section>
  </section>;
}
