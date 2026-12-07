import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Play, RefreshCw, Save, Search, ShieldCheck, Users } from "lucide-react";
import { api, type PersonGroupDigestChatStatus, type PersonGroupDigestMode, type PersonGroupDigestSettingsSnapshot } from "../api";
import { DetailDrawer } from "./DetailDrawer";

function formatShortTime(iso: string | null): string {
  if (!iso) return "从未消化";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function PersonGroupDigestDrawer({
  onClose,
  onDigested
}: {
  onClose: () => void;
  onDigested?: () => void;
}) {
  const [snapshot, setSnapshot] = useState<PersonGroupDigestSettingsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [runningChatId, setRunningChatId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");

  const [enabled, setEnabled] = useState(true);
  const [mode, setMode] = useState<PersonGroupDigestMode>("all");
  const [allowlist, setAllowlist] = useState<string[]>([]);
  const [denylist, setDenylist] = useState<string[]>([]);
  const [batchThreshold, setBatchThreshold] = useState("40");
  const [idleHours, setIdleHours] = useState("6");

  const applySnapshot = useCallback((next: PersonGroupDigestSettingsSnapshot) => {
    setSnapshot(next);
    setEnabled(next.enabled);
    setMode(next.mode);
    setAllowlist(next.allowlist);
    setDenylist(next.denylist);
    setBatchThreshold(String(next.batchThreshold));
    setIdleHours(String(next.idleHours));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      applySnapshot(await api.larkPersonGroupDigestSettings());
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [applySnapshot]);

  useEffect(() => { void load(); }, [load]);

  const parsedBatch = Number(batchThreshold);
  const parsedIdle = Number(idleHours);
  const invalidNumbers = !Number.isInteger(parsedBatch) || parsedBatch < 10 || parsedBatch > 200
    || !Number.isInteger(parsedIdle) || parsedIdle < 1 || parsedIdle > 48;

  const dirty = useMemo(() => {
    if (!snapshot) return false;
    return (
      enabled !== snapshot.enabled
      || mode !== snapshot.mode
      || parsedBatch !== snapshot.batchThreshold
      || parsedIdle !== snapshot.idleHours
      || JSON.stringify([...allowlist].sort()) !== JSON.stringify([...snapshot.allowlist].sort())
      || JSON.stringify([...denylist].sort()) !== JSON.stringify([...snapshot.denylist].sort())
    );
  }, [snapshot, enabled, mode, parsedBatch, parsedIdle, allowlist, denylist]);

  const isIncludedDraft = useCallback((chatId: string) => (
    mode === "allowlist" ? allowlist.includes(chatId) : !denylist.includes(chatId)
  ), [mode, allowlist, denylist]);

  const toggleGroup = (chatId: string) => {
    setNotice("");
    if (mode === "allowlist") {
      setAllowlist((cur) => cur.includes(chatId) ? cur.filter((x) => x !== chatId) : [...cur, chatId]);
    } else {
      setDenylist((cur) => cur.includes(chatId) ? cur.filter((x) => x !== chatId) : [...cur, chatId]);
    }
  };

  const save = async () => {
    if (!snapshot || busy || invalidNumbers || !dirty) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await api.updateLarkPersonGroupDigestSettings({
        enabled,
        mode,
        allowlist,
        denylist,
        batchThreshold: parsedBatch,
        idleHours: parsedIdle
      });
      applySnapshot(updated);
      setNotice("群聊旁观沉淀策略已保存生效。");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const runDigestForGroup = async (group: PersonGroupDigestChatStatus, lookbackHours?: number) => {
    setRunningChatId(group.chatId);
    setError("");
    setNotice("");
    try {
      const res = await api.runLarkPersonGroupDigest({ chatId: group.chatId, force: true, lookbackHours });
      if (res.status === "updated") {
        const names = (res.updatedPersons ?? []).map((p) => p.displayName).join("、");
        setNotice(`「${group.title}」已消化 ${res.substantiveMessages ?? 0} 条有效消息，更新了 ${res.updatedPersons?.length ?? 0} 位人物档案（${names}）。`);
        onDigested?.();
      } else if (res.status === "no_pending_messages") {
        setNotice(`「${group.title}」暂无新增未消化消息。如需回补近期聊天，可点「回溯 24h」。`);
      } else if (res.status === "no_substantive_messages") {
        setNotice(`「${group.title}」本批 ${res.processedMessages ?? 0} 条消息均为水词/表情/图片，已推进水位跳过。`);
      } else if (res.status === "no_changes") {
        setNotice(`「${group.title}」已消化 ${res.substantiveMessages ?? 0} 条有效消息，暂无新增长期事实变更。`);
      } else {
        setNotice(`「${group.title}」执行状态：${res.status}`);
      }
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setRunningChatId(null);
    }
  };

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = snapshot?.groups ?? [];
    if (!q) return list;
    return list.filter((g) => g.title.toLowerCase().includes(q) || g.chatId.toLowerCase().includes(q));
  }, [snapshot, search]);

  const includedCount = useMemo(
    () => (snapshot?.groups ?? []).filter((g) => isIncludedDraft(g.chatId)).length,
    [snapshot, isIncludedDraft]
  );

  return (
    <DetailDrawer
      title="全量群聊旁观沉淀（L3）"
      onClose={onClose}
      footer={snapshot ? (
        <>
          <div className="personaSaveState">
            {dirty ? "有未保存的策略修改" : `当前生效：${enabled ? (mode === "all" ? `全群模式（已纳 ${includedCount} 群）` : `白名单模式（已选 ${allowlist.length} 群）`) : "已暂停"}`}
          </div>
          <div className="personaFooterActions">
            <button type="button" className="ghostButton" disabled={loading || busy} onClick={() => void load()}>
              <RefreshCw size={14} /> 刷新
            </button>
            <button type="button" className={dirty ? "primaryButton" : "ghostButton"} disabled={busy || invalidNumbers || !dirty} onClick={() => void save()}>
              <Save size={14} /> {dirty ? "保存策略" : "已保存"}
            </button>
          </div>
        </>
      ) : undefined}
    >
      <div className="peDigestDrawerBody">
        <p className="peCardHint" style={{ margin: 0 }}>按群游标低频消化未 @ 机器人的客观业务讨论，仅沉淀职责、领域、项目与公开承诺。</p>
        {error && <div className="error" role="alert">{error}</div>}
        {notice && <div className="notice" role="status">{notice}</div>}
        {loading && !snapshot ? (
          <div className="peEmpty" role="status">正在读取群聊沉淀策略…</div>
        ) : snapshot && (
          <>
            <section className="peCard">
              <div className="peCardHeader">
                <h3 className="peCardTitle">沉淀范围与开关</h3>
                <label className="peToggleInline">
                  <input type="checkbox" checked={enabled} disabled={busy} onChange={(e) => { setEnabled(e.target.checked); setNotice(""); }} />
                  <span>{enabled ? "自动巡检已开启" : "已暂停自动巡检"}</span>
                </label>
              </div>
              <div className="segmentedControl" role="radiogroup" aria-label="群聊旁观沉淀模式">
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === "all"}
                  className={mode === "all" ? "active" : ""}
                  disabled={busy}
                  onClick={() => { setMode("all"); setNotice(""); }}
                >
                  全部群聊（默认，支持排除）
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === "allowlist"}
                  className={mode === "allowlist" ? "active" : ""}
                  disabled={busy}
                  onClick={() => { setMode("allowlist"); setNotice(""); }}
                >
                  仅白名单群（精细勾选）
                </button>
              </div>
              <div className="peGrid2">
                <label className="peField">
                  <span className="peFieldLabel">满批触发条数（10~200 条有效消息）</span>
                  <input
                    className="peInput"
                    type="number"
                    min={10}
                    max={200}
                    disabled={busy}
                    value={batchThreshold}
                    onChange={(e) => { setBatchThreshold(e.target.value); setNotice(""); }}
                  />
                </label>
                <label className="peField">
                  <span className="peFieldLabel">沉默收尾间隔（1~48 小时，≥5 条触发）</span>
                  <input
                    className="peInput"
                    type="number"
                    min={1}
                    max={48}
                    disabled={busy}
                    value={idleHours}
                    onChange={(e) => { setIdleHours(e.target.value); setNotice(""); }}
                  />
                </label>
              </div>
              <p className="peCardHint" style={{ margin: 0 }}>
                <ShieldCheck size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                硬护栏：旁观消化仅写客观职责/领域/项目与公开承诺，初始置信度 0.50、默认限本群作用域，绝不改动称呼/语气/锁定字段，也不读入私聊记忆。
              </p>
            </section>

            <section className="peCard">
              <div className="peCardHeader">
                <h3 className="peCardTitle">
                  <Users size={14} style={{ verticalAlign: "-2px", marginRight: 6 }} />
                  已观测群聊（{snapshot.groups.length} 群 · {includedCount} 群启用）
                </h3>
                <span className="peCardHint">
                  {mode === "all" ? "点击状态胶囊可将该群移入/移出排除列表" : "点击状态胶囊可将该群加入/移出白名单"}
                </span>
              </div>
              <div className="peSearchBox">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  placeholder="搜索群名称或 oc_ 群 ID…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="peDigestGroupList">
                {filteredGroups.length === 0 ? (
                  <div className="peEmpty">暂无匹配的飞书群记录</div>
                ) : filteredGroups.map((group) => {
                  const included = isIncludedDraft(group.chatId);
                  const isRunning = runningChatId === group.chatId;
                  return (
                    <div className={`peDigestGroupRow${included ? "" : " muted"}`} key={group.chatId}>
                      <div className="peDigestGroupInfo">
                        <div className="peDigestGroupTitleRow">
                          <strong className="peDigestGroupName" title={group.title}>{group.title}</strong>
                          <span className="peOpenIdBtn" style={{ cursor: "default" }}>
                            {group.chatId.length > 16 ? `${group.chatId.slice(0, 8)}…${group.chatId.slice(-5)}` : group.chatId}
                          </span>
                        </div>
                        <div className="peDigestGroupMeta">
                          <span>待沉淀 <strong>{group.substantivePendingCount}</strong> 条有效 / {group.pendingCount} 条总增量</span>
                          <span>· 已消化 {group.digestedBatches} 批（{formatShortTime(group.lastDigestedAt)}）</span>
                        </div>
                        {group.lastError && <div className="peDigestGroupErr">上次错误：{group.lastError}</div>}
                      </div>
                      <div className="peDigestGroupActions">
                        <button
                          type="button"
                          className={`peLockToggle${included ? " locked" : ""}`}
                          disabled={busy}
                          onClick={() => toggleGroup(group.chatId)}
                        >
                          {included && <Check size={11} />}
                          <span>{included ? (mode === "allowlist" ? "已入白名单" : "已纳入") : (mode === "allowlist" ? "未选中" : "已排除")}</span>
                        </button>
                        <button
                          type="button"
                          className="ghostButton"
                          disabled={Boolean(runningChatId) || busy}
                          title="按当前游标立即消化该群增量"
                          onClick={() => void runDigestForGroup(group)}
                        >
                          <Play size={12} /> {isRunning ? "消化中…" : "立即消化"}
                        </button>
                        <button
                          type="button"
                          className="ghostButton"
                          disabled={Boolean(runningChatId) || busy}
                          title="忽略当前游标，回溯最近 24 小时群聊增量并沉淀"
                          onClick={() => void runDigestForGroup(group, 24)}
                        >
                          回溯 24h
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </DetailDrawer>
  );
}
