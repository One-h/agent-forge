import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowUpRight, ChevronLeft, ChevronRight, CircleAlert, Cpu, Download, Filter, GitCommitHorizontal, Send, ShieldCheck, Workflow, X } from "lucide-react";
import { api, type LarkTaskDetail, type LarkTaskEngine } from "../api";
import { DetailDrawer } from "../components/DetailDrawer";
import { LarkRefreshButton, LarkWorkspaceHeader } from "../components/LarkWorkspaceHeader";
import { formatTime } from "../i18n";

const taskStatus: Record<string, string> = {
  authorizing: "派工审批中", queued: "待执行", running: "执行中", awaiting_review: "待验收",
  awaiting_worker_clarification: "待 Worker 确认", finished: "已结束", accepted: "验收通过",
  changes_requested: "待修改", blocked: "受阻", failed: "失败", uncertain: "状态待确认",
  rejected: "派工未批准", expired: "派工审批超时"
};
const executionStatus: Record<string, string> = {
  queued: "排队中", submitted: "已提交引擎", completed: "执行完成", failed: "执行失败",
  cancelled: "已结束", interrupted: "执行中断", steering: "正在追加输入", uncertain: "执行未确认"
};
const deliveryStatus: Record<string, string> = {
  queued: "待投递", uploading: "文件上传未确认", sending: "投递未确认", sent: "已发回飞书", invalid_artifact: "文件校验失败"
};
const verdicts: Record<string, string> = { pass: "验收通过", "changes requested": "待修改", inconclusive: "未得出结论" };
const engines: Record<string, string> = { codex: "Codex", claude: "Claude", dsh: "DSH", opencode: "OpenCode", agy: "AGY", requester: "请求人" };
const pageSize = 50;

function engineText(value: LarkTaskEngine) { return engines[value.engine] ?? value.engine; }
function chatText(value: string | null) { return value === "group" ? "群聊" : value === "p2p" ? "私聊" : null; }
function stateBadge(value: string) {
  if (["completed", "accepted", "sent", "pass"].includes(value)) return "done";
  if (["failed", "rejected", "interrupted", "invalid_artifact"].includes(value)) return "failed";
  if (["running", "submitted", "steering"].includes(value)) return "running";
  if (["authorizing", "awaiting_review", "awaiting_worker_clarification", "blocked", "changes_requested", "changes requested",
    "expired", "uncertain", "inconclusive", "uploading", "sending"].includes(value)) return "stale";
  return "neutral";
}

function Badge({ value, labels }: { value: string; labels: Record<string, string> }) {
  return <span className={`badge ${stateBadge(value)}`}>{Object.hasOwn(labels, value) ? labels[value] : value}</span>;
}

function TaskDetail({ task }: { task: LarkTaskDetail }) {
  const { execution, result, review, delivery } = task;
  const worker = execution ?? task.worker;
  const delivered = delivery.filter(item => item.state === "sent" && item.receipt).length;
  const deliveryState = delivery.length === 0 ? "无投递记录"
    : delivered === delivery.length ? "sent"
    : delivery.some(item => item.state === "invalid_artifact") ? "invalid_artifact"
    : delivery.some(item => item.state === "sending" || item.state === "sent") ? "sending"
    : delivery.some(item => item.state === "uploading") ? "uploading" : "queued";
  const noReview = !review.required ? "未设置验收" : review.pending ? "awaiting_review" : "尚无验收结论";
  return <div className="drawerStack larkTaskDetail">
    <section className="larkTaskOverview">
      <div className="larkTaskSectionHeading"><h3>任务目标</h3><Badge value={task.status} labels={taskStatus} /></div>
      <p className="larkTaskText larkTaskGoal">{task.goal}</p>
      <dl className="larkTaskMeta">
        <div><dt>请求人</dt><dd>{[task.requesterName, chatText(task.chatType)].filter(Boolean).join(" · ") || "—"}</dd></div>
        <div><dt>请求时间</dt><dd>{task.requestedAt ? <time dateTime={task.requestedAt}>{formatTime(task.requestedAt)}</time> : "—"}</dd></div>
        <div><dt>原消息</dt><dd><Link className="inlineLink" to={`/lark-messages/${task.messageId}`}>消息 #{task.messageId}<ArrowUpRight size={14} aria-hidden="true" /></Link></dd></div>
      </dl>
    </section>
    <section className="larkTaskDetailSection" aria-labelledby="lark-task-progress">
      <h3 id="lark-task-progress">任务进展</h3>
      <dl className="larkTaskStages">
        <div><dt><Cpu size={15} aria-hidden="true" /> Worker 执行</dt>
          <dd><Badge value={execution?.state ?? "尚未提交"} labels={executionStatus} />
            <small>{[engineText(worker), worker.model].filter(Boolean).join(" · ")}</small></dd>
        </div>
        <div><dt><ShieldCheck size={15} aria-hidden="true" /> 结果验收</dt>
          <dd><Badge value={review.decision && !review.pending ? review.decision.verdict : noReview} labels={review.pending ? taskStatus : verdicts} />
            {review.reviewer && <small>{engineText(review.reviewer)}</small>}</dd>
        </div>
        <div><dt><Send size={15} aria-hidden="true" /> 飞书投递</dt>
          <dd><Badge value={deliveryState} labels={deliveryStatus} />
            {delivery.length > 0 && <small>已确认 {delivered} / {delivery.length}{delivery.length === 50 ? " · 最近 50 条" : ""}</small>}</dd>
        </div>
      </dl>
    </section>
    {result && <section className="larkTaskDetailSection">
      <h3>已保存的结果</h3>
      {result.text && <p className="larkTaskText">{result.text}</p>}
      {result.artifacts.length > 0 && <ul className="larkTaskRecords" aria-label="冻结产物">
        {result.artifacts.map(file => <li key={file.id}>
          {file.commitId ? <span><GitCommitHorizontal size={16} /><code>{file.commitId}</code></span>
            : file.size !== null ? <a className="inlineLink" href={api.larkTaskFile(task.id, result.id, file.id)} download>
              <Download size={16} />{file.name}<small className="muted">{file.size.toLocaleString("zh-CN")} B</small></a>
              : <span>{file.name}</span>}
        </li>)}
      </ul>}
    </section>}
    {review.decision && !review.pending && <section className="larkTaskDetailSection">
      <h3>验收结论</h3>
      <p className="larkTaskText">{review.decision.reason || verdicts[review.decision.verdict]}</p>
    </section>}
    {delivery.length > 0 && <section className="larkTaskDetailSection">
      <h3>投递回执</h3>
      <ul className="larkTaskRecords">{delivery.map(item => <li key={item.id}>
        <span><Badge value={item.state === "sent" && !item.receipt ? "sending" : item.state} labels={deliveryStatus} />{item.artifactName ?? "结果消息"}</span>
        {(item.attemptedAt || item.receipt) && <small className="muted">
          {[item.attemptedAt ? formatTime(item.attemptedAt) : null, item.receipt].filter(Boolean).join(" · ")}
        </small>}
      </li>)}</ul>
    </section>}
  </div>;
}

export function LarkTasksPage() {
  const { taskId } = useParams();
  const [params, setParams] = useSearchParams();
  const messageId = Number(params.get("messageId"));
  const filterMessage = Number.isSafeInteger(messageId) && messageId > 0 ? messageId : undefined;
  const status = params.get("status") ?? "";
  const offsetValue = Number(params.get("offset"));
  const offset = Number.isSafeInteger(offsetValue) && offsetValue >= 0 ? offsetValue : 0;
  const [version, refresh] = useState(0);
  const [page, setPage] = useState<Awaited<ReturnType<typeof api.larkTasks>> | null>(null);
  const [detail, setDetail] = useState<LarkTaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setPage(null);
    void api.larkTasks({ messageId: filterMessage, status: status || undefined, offset }, controller.signal)
      .then(next => { if (!controller.signal.aborted) setPage(next); })
      .catch((err: { statusCode?: number }) => {
        if (!controller.signal.aborted) setError(err.statusCode === 503 ? "派工查询不可用。请检查 Lark Agent 连接和派工模块。" : "派工记录加载失败。");
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filterMessage, status, offset, version]);
  useEffect(() => {
    const controller = new AbortController();
    setDetail(null); setDetailError("");
    if (taskId) void api.larkTask(taskId, controller.signal).then(next => {
      if (!controller.signal.aborted) setDetail(next);
    }).catch((err: { statusCode?: number }) => {
      if (!controller.signal.aborted) setDetailError(err.statusCode === 404 ? "未找到派工任务，或当前运行时不支持查询。" : "派工详情加载失败。");
    });
    return () => controller.abort();
  }, [taskId, version]);
  const update = (values: Record<string, string>) => setParams(current => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(values)) value ? next.set(key, value) : next.delete(key);
    return next;
  });
  const search = params.size ? `?${params}` : "";
  const rerun = () => refresh(current => current + 1);

  return <section className="pageStack larkTasksPage">
    <LarkWorkspaceHeader title="派工任务" icon={<Workflow size={18} />} actions={<LarkRefreshButton label="刷新派工任务" onClick={rerun} disabled={loading} />} />
    <div className="toolbar larkTaskToolbar">
      <label className="larkTaskStatusFilter">
        <Filter size={15} aria-hidden="true" />
        <select aria-label="任务状态" value={status} onChange={event => update({ status: event.target.value, offset: "" })}>
          <option value="">全部状态</option>
          {Object.entries(taskStatus).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {filterMessage && <button type="button" className="ghostButton" aria-label={`清除消息 #${filterMessage} 筛选`} onClick={() => update({ messageId: "", offset: "" })}>
        消息 #{filterMessage}<X size={14} aria-hidden="true" />
      </button>}
      <span className="toolbarCount">第 {Math.floor(offset / pageSize) + 1} 页{page && ` · ${page.items.length} 条`}</span>
    </div>
    <div className="larkTaskPanel" aria-busy={loading}>
      <div className="larkTaskRow larkTaskListHeader" aria-hidden="true"><span>任务</span><span>执行引擎</span><span>状态</span><span>请求时间</span></div>
      {!!page?.items.length && <ul className="larkTaskList" aria-label="派工记录">{page.items.map(task => <li key={task.id}>
        <Link className="larkTaskRow larkTaskLink" to={`/lark-tasks/${encodeURIComponent(task.id)}${search}`} aria-current={taskId === task.id ? "page" : undefined}>
          <span className="larkTaskSummary">
            <strong title={task.goal}>{task.goal}</strong>
            <small>{[task.requesterName, chatText(task.chatType), `消息 #${task.messageId}`].filter(Boolean).join(" · ")}</small>
          </span>
          <span className="larkTaskEngine"><span>{engineText(task.worker)}</span>{task.worker.model && <small title={task.worker.model}>{task.worker.model}</small>}</span>
          <span className="larkTaskRowStatus"><Badge value={task.status} labels={taskStatus} /></span>
          <span className="larkTaskTime">{task.requestedAt ? <time dateTime={task.requestedAt}>{formatTime(task.requestedAt)}</time> : "—"}</span>
          <ChevronRight className="larkTaskChevron" size={16} aria-hidden="true" />
        </Link>
      </li>)}</ul>}
      {loading && <div className="emptyState larkTaskEmpty" role="status">正在加载派工任务…</div>}
      {!loading && error && <div className="emptyState larkTaskEmpty" role="alert">
        <CircleAlert size={20} aria-hidden="true" /><span>{error}</span>
        <button type="button" className="ghostButton" onClick={rerun}>重试</button>
      </div>}
      {!loading && !error && !page?.items.length && <div className="emptyState larkTaskEmpty">
        <Workflow size={22} aria-hidden="true" /><span>{status || filterMessage ? "暂无符合条件的派工任务" : "暂无派工任务"}</span>
        {(status || filterMessage) && <button type="button" className="ghostButton" onClick={() => update({ status: "", messageId: "", offset: "" })}>清除筛选</button>}
      </div>}
    </div>
    {(offset > 0 || page?.hasMore) && <nav className="approvalPagination" aria-label="派工任务分页">
      <button className="iconButton" title="上一页" aria-label="上一页" disabled={loading || offset === 0} onClick={() => update({ offset: offset > pageSize ? String(offset - pageSize) : "" })}><ChevronLeft size={16} /></button>
      <button className="iconButton" title="下一页" aria-label="下一页" disabled={loading || !page?.hasMore} onClick={() => update({ offset: String(offset + pageSize) })}><ChevronRight size={16} /></button>
    </nav>}
    {taskId && <TaskDrawer detail={detail?.id === taskId ? detail : null} error={detailError} search={search} refresh={rerun} />}
  </section>;
}

function TaskDrawer({ detail, error, search, refresh }: { detail: LarkTaskDetail | null; error: string; search: string; refresh: () => void }) {
  const navigate = useNavigate();
  const destination = `/lark-tasks${search}`;
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") navigate(destination); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [destination, navigate]);
  return <DetailDrawer kicker="派工任务" title="任务详情" onClose={() => navigate(destination)}
    actions={<LarkRefreshButton label="刷新派工详情" onClick={refresh} />}>
    {error ? <div className="error" role="alert">{error}</div> : detail ? <TaskDetail task={detail} /> : <div className="emptyState" role="status">正在加载派工详情…</div>}
  </DetailDrawer>;
}
