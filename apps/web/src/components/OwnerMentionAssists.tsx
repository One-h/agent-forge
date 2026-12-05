import { useEffect, useRef, useState } from "react";
import { Check, MessageCircle, Send } from "lucide-react";
import { api, type OwnerMentionAssist } from "../api";
import { InboxRecord } from "./InboxRecord";
import { LarkRefreshButton } from "./LarkWorkspaceHeader";

const labels: Record<OwnerMentionAssist["status"], string> = {
  pending: "等待分析", handling: "处理中", reconsidering: "结合新回复重新判断", ready: "已确认待投递",
  needs_owner: "需要本人确认", ignored: "无需处理", sent: "机器人已发送", dismissed: "已忽略"
};

export function OwnerMentionAssistMessage({ item, onRefresh }: { item: OwnerMentionAssist; onRefresh: () => Promise<void> }) {
  const [draft, setDraft] = useState(item.draft);
  const [version] = useState(item.version);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const stale = conflict || item.version !== version;
  const editable = item.enabled === true && item.status === "needs_owner";
  const decide = async (action: "send" | "dismiss") => {
    if (!editable || busy || stale) return;
    setBusy(true); setError("");
    try {
      const { item: saved } = await api.decideOwnerMentionAssist(item.id, { action, ...(action === "send" ? { text: draft } : {}), version });
      if (saved.id !== item.id || !(action === "send" ? ["ready", "sent"].includes(saved.status) : saved.status === "dismissed")) {
        throw new Error("处理结果未确认，请刷新记录核对。");
      }
      setConflict(true);
      await onRefresh();
    } catch (err) {
      if (err && typeof err === "object" && "statusCode" in err && err.statusCode === 409) {
        setConflict(true); setError("消息已有更新，请刷新记录后重新确认。");
      } else { setError(String(err)); }
    } finally { setBusy(false); }
  };
  return <InboxRecord title="群聊协同" meta={`消息 #${item.lark_message_id}`} preview={item.content} status={item.status} label={labels[item.status] ?? item.status}>
    <div className="inboxOriginal"><small className="muted">原消息</small><p className="personalInboxContent">{item.content}</p></div>
    {item.ownerResponses.length > 0 && <div className="ownerMentionResponses"><strong>本人群内回复</strong>{item.ownerResponses.map(response => <div key={response.id}>
      <small className="subtle personalInboxContent">{response.message_at}{response.reply_to_message_id ? ` · 回复 ${response.reply_to_message_id}` : ""}</small>
      <p className="personalInboxContent">{response.content}</p>
    </div>)}</div>}
    {item.reason && <p className="personalInboxContent muted">原因：{item.reason}</p>}
    {item.question && <p className="inboxQuestion personalInboxContent">{item.question}</p>}
    {!item.enabled && <p className="subtle">此记录当前不可审核或发送。</p>}
    {error && <p className="inboxWarning" role="alert">{error}</p>}
    {stale && editable && <p className="inboxWarning" role="status">记录已有变化，请刷新后重新检查草稿。</p>}
    {editable ? <>
      <label className="inboxDraftLabel">机器人回复草稿<textarea disabled={busy || stale} maxLength={20_000} rows={4} value={draft} onChange={event => setDraft(event.target.value)} /></label>
      <div className="inboxActions"><button type="button" className="primaryButton" disabled={busy || stale || !draft.trim()} onClick={() => void decide("send")}><Send size={15} aria-hidden="true" />确认机器人发送</button>
        <button type="button" className="ghostButton" disabled={busy || stale} onClick={() => void decide("dismiss")}><Check size={15} aria-hidden="true" />忽略</button></div>
    </> : item.draft && <p className="personalInboxContent">机器人草稿：{item.draft}</p>}
    <small className="muted inboxTechnical">{item.chat_id} · {item.sender_id} · #{item.id} · v{item.version}</small>
  </InboxRecord>;
}

export function OwnerMentionAssists() {
  const [items, setItems] = useState<OwnerMentionAssist[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [all, setAll] = useState(false);
  const [revision, setRevision] = useState(0);
  const active = useRef(true);
  const requestSequence = useRef(0);
  const load = async () => {
    const sequence = ++requestSequence.current;
    const result = await api.ownerMentionAssists();
    if (!Array.isArray(result.items)) throw new Error("群聊协同 API 返回了未知格式。");
    if (active.current && sequence === requestSequence.current) { setItems(result.items); setError(""); }
  };
  const refresh = async () => {
    setLoading(true);
    try { await load(); setRevision(value => value + 1); }
    catch (err) { setError(`群聊协同暂不可用：${String(err)}`); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    active.current = true;
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load().catch(err => { if (active.current) setError(`群聊协同暂不可用：${String(err)}`); });
    }, 10_000);
    return () => { active.current = false; ++requestSequence.current; window.clearInterval(timer); };
  }, []);
  const visible = items?.filter(item => all || !["sent", "dismissed", "ignored"].includes(item.status)) ?? [];
  return <section className="inboxSection" aria-labelledby="owner-mention-assists">
    <div className="inboxSectionHeading">
      <h3 id="owner-mention-assists">群聊协同待确认</h3>
      <span className="muted">{items ? `${visible.length} 条` : "—"}</span>
      <LarkRefreshButton label="刷新群聊协同" disabled={loading} onClick={() => void refresh()} />
    </div>
    {error && <p className="inboxWarning" role="alert">{error}</p>}
    <div className="segmentedControl" role="group" aria-label="群聊协同筛选">
      <button type="button" className={!all ? "active" : ""} aria-pressed={!all} onClick={() => setAll(false)}>待确认</button>
      <button type="button" className={all ? "active" : ""} aria-pressed={all} onClick={() => setAll(true)}>全部协同记录</button>
    </div>
    <div className="inboxRecords" aria-busy={loading}>
      {!items && !error && <div className="emptyState inboxEmpty" role="status">正在加载群聊协同…</div>}
      {!items && error && <div className="emptyState inboxEmpty"><button type="button" className="ghostButton" disabled={loading} onClick={() => void refresh()}>重试加载</button></div>}
      {items && visible.length === 0 && <div className="emptyState inboxEmpty">
        <MessageCircle size={20} aria-hidden="true" /><span>{all ? "暂无协同记录" : "暂无待确认记录"}</span>
      </div>}
      {visible.map(item => <OwnerMentionAssistMessage key={`${item.id}:${revision}`} item={item} onRefresh={load} />)}
    </div>
  </section>;
}
