import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Copy, Eye, Globe, Lock, Plus, Save, Sparkles, Trash2, Unlock, Users, X } from "lucide-react";
import {
  api,
  type FamiliarityLevel,
  type PersonEntityPatch,
  type PersonFacetDimension,
  type PersonLockableField,
  type PersonMemoryCategory,
  type PersonProfileDetail
} from "../api";
import { formatTime } from "../i18n";
import "./personDirectory.css";

const familiarityLabels: Record<FamiliarityLevel, string> = {
  stranger: "初识",
  acquaintance: "浅识",
  familiar: "熟悉",
  close_collaborator: "深度熟人"
};

const dimensionLabels: Record<PersonFacetDimension, string> = {
  identity: "身份",
  role: "职责",
  domain: "领域",
  style: "习惯",
  temperament: "性格风格",
  relationship: "关系",
  boundary: "避雷红线"
};

const memoryCategoryLabels: Record<PersonMemoryCategory, string> = {
  commitment: "约定",
  preference: "偏好",
  project_context: "项目背景",
  milestone: "里程碑"
};

const actorLabels: Record<string, string> = {
  explicit_tool: "对话即时记住",
  async_extractor: "后台异步提炼",
  group_ambient_digest: "群聊旁观沉淀",
  owner_manual: "管理员手工编辑",
  contact_sync: "联系人同步"
};

const targetLabels: Record<string, string> = {
  "entity.preferredAddress": "偏好称呼",
  "entity.roleTitle": "岗位职责",
  "entity.department": "部门",
  "entity.relationship": "相处关系",
  "entity.tonePreference": "语气偏好",
  "entity.communicationStyle": "表达习惯",
  "entity.domainTags": "关注领域",
  "entity.summary": "综合印象",
  "entity.lockedFields": "字段锁",
  "baseline.init": "历史全量基线导入"
};

function friendlyTarget(target: string): string {
  if (targetLabels[target]) return targetLabels[target];
  if (target.startsWith("facet:")) return `认知 #${target.slice(6)}`;
  if (target.startsWith("memory:")) return `记忆 #${target.slice(7)}`;
  return target;
}

function ScopeBadge({ scope }: { scope: string }) {
  if (scope === "private") {
    return <span className="peScopeChip private"><Lock size={10} /> 仅私聊</span>;
  }
  if (scope === "shared") {
    return <span className="peScopeChip shared"><Globe size={10} /> 公共</span>;
  }
  return <span className="peScopeChip group"><Users size={10} /> 群 {scope.slice(6, 13)}…</span>;
}

type DraftState = {
  preferredAddress: string;
  roleTitle: string;
  department: string;
  relationship: string;
  tonePreference: string;
  communicationStyle: string;
  domainTags: string[];
  summary: string;
  lockedFields: PersonLockableField[];
};

function draftFromDetail(detail: PersonProfileDetail): DraftState {
  const e = detail.entity;
  return {
    preferredAddress: e.preferredAddress,
    roleTitle: e.roleTitle,
    department: e.department,
    relationship: e.relationship,
    tonePreference: e.tonePreference,
    communicationStyle: e.communicationStyle,
    domainTags: [...e.domainTags],
    summary: e.summary,
    lockedFields: [...e.lockedFields]
  };
}

function avatarLetters(name: string, addr: string, openId: string): string {
  const base = (addr.trim() || name.trim() || openId).replace(/^ou_/, "");
  return [...base].slice(0, 2).join("").toUpperCase();
}

export function PersonProfilePanel({
  openId,
  compact = false,
  onBack,
  onChanged
}: {
  openId: string;
  compact?: boolean;
  onBack?: () => void;
  onChanged?: () => void;
}) {
  const [detail, setDetail] = useState<PersonProfileDetail | null>(null);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [subTab, setSubTab] = useState<"profile" | "facets" | "history">("profile");
  const [showPreview, setShowPreview] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [newFacetDim, setNewFacetDim] = useState<PersonFacetDimension>("boundary");
  const [newFacetScope, setNewFacetScope] = useState<"shared" | "private">("shared");
  const [newFacetText, setNewFacetText] = useState("");

  const [newMemCat, setNewMemCat] = useState<PersonMemoryCategory>("commitment");
  const [newMemScope, setNewMemScope] = useState<"private" | "shared">("private");
  const [newMemText, setNewMemText] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await api.larkPersonProfile(openId);
      setDetail(next);
      setDraft(draftFromDetail(next));
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [openId]);

  useEffect(() => {
    setShowPreview(false);
    setNotice("");
    void load();
  }, [load]);

  const dirty = useMemo(() => {
    if (!detail || !draft) return false;
    const e = detail.entity;
    return (
      draft.preferredAddress !== e.preferredAddress
      || draft.roleTitle !== e.roleTitle
      || draft.department !== e.department
      || draft.relationship !== e.relationship
      || draft.tonePreference !== e.tonePreference
      || draft.communicationStyle !== e.communicationStyle
      || draft.summary !== e.summary
      || JSON.stringify(draft.domainTags) !== JSON.stringify(e.domainTags)
      || JSON.stringify([...draft.lockedFields].sort()) !== JSON.stringify([...e.lockedFields].sort())
    );
  }, [detail, draft]);

  const toggleLock = (field: PersonLockableField) => {
    setDraft((cur) => {
      if (!cur) return cur;
      const locked = cur.lockedFields.includes(field)
        ? cur.lockedFields.filter((f) => f !== field)
        : [...cur.lockedFields, field];
      return { ...cur, lockedFields: locked };
    });
    setNotice("");
  };

  const commitTagInput = () => {
    const pieces = tagInput.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean);
    if (pieces.length === 0) return;
    setDraft((cur) => {
      if (!cur) return cur;
      const merged = [...cur.domainTags];
      for (const p of pieces) {
        if (!merged.includes(p) && merged.length < 12) merged.push(p);
      }
      return { ...cur, domainTags: merged };
    });
    setTagInput("");
  };

  const removeTag = (tag: string) => {
    setDraft((cur) => (cur ? { ...cur, domainTags: cur.domainTags.filter((t) => t !== tag) } : cur));
  };

  const saveProfile = async () => {
    if (!draft) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const pendingTags = tagInput.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean);
      const mergedTags = [...draft.domainTags];
      for (const p of pendingTags) {
        if (!mergedTags.includes(p) && mergedTags.length < 12) mergedTags.push(p);
      }
      const patch: PersonEntityPatch = {
        preferredAddress: draft.preferredAddress,
        roleTitle: draft.roleTitle,
        department: draft.department,
        relationship: draft.relationship,
        tonePreference: draft.tonePreference,
        communicationStyle: draft.communicationStyle,
        domainTags: mergedTags,
        summary: draft.summary,
        lockedFields: draft.lockedFields
      };
      const updated = await api.patchLarkPerson(openId, patch);
      setDetail(updated);
      setDraft(draftFromDetail(updated));
      setTagInput("");
      setNotice("人物档案已保存；已锁定字段不会被 AI 自动演进覆盖。");
      onChanged?.();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const triggerEvolve = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api.evolveLarkPerson(openId, {});
      await load();
      onChanged?.();
      if (result.status === "no_pending_messages") {
        setNotice("暂无新的已完成对话需要提炼。");
      } else if (result.status === "no_changes") {
        setNotice(`已扫描 ${result.processedTurns} 轮新对话，暂无需要新增或修订的长期认知。`);
      } else if (result.status === "updated") {
        setNotice(`已从 ${result.processedTurns} 轮新对话中合并 ${result.changes.length} 项认知更新。`);
      } else {
        setNotice(`当前状态：${result.status}`);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddFacet = async () => {
    if (!newFacetText.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.addLarkPersonFacet(openId, {
        dimension: newFacetDim,
        statement: newFacetText.trim(),
        scope: newFacetScope,
        lockedByOwner: true
      });
      setDetail(res.profile);
      setDraft(draftFromDetail(res.profile));
      setNewFacetText("");
      setNotice("已新增认知并默认锁定。");
      onChanged?.();
    } catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  };

  const handleAddMemory = async () => {
    if (!newMemText.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.addLarkPersonMemory(openId, {
        category: newMemCat,
        content: newMemText.trim(),
        scope: newMemScope,
        importance: 4,
        lockedByOwner: true
      });
      setDetail(res.profile);
      setDraft(draftFromDetail(res.profile));
      setNewMemText("");
      setNotice("已新增关键互动记忆。");
      onChanged?.();
    } catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  };

  const copyOpenId = () => {
    void navigator.clipboard?.writeText(openId);
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1500);
  };

  if (loading) {
    return <div className="peEmpty" role="status">正在加载人物档案…</div>;
  }
  if (!detail || !draft) {
    return (
      <div className="peScrollBody">
        <div className="error" role="alert">
          {error || "加载人物档案失败"}{" "}
          <button type="button" className="ghostButton" onClick={() => void load()}>重试</button>
        </div>
      </div>
    );
  }

  const { entity, facets, memories, recentEvolutions, promptPreview } = detail;

  const renderLockToggle = (field: PersonLockableField, label: string) => {
    const locked = draft.lockedFields.includes(field);
    return (
      <button
        type="button"
        className={`peLockToggle${locked ? " locked" : ""}`}
        title={locked ? `已锁定「${label}」（AI 不可覆盖），点击解锁` : `点击锁定「${label}」防止 AI 自动覆盖`}
        aria-pressed={locked}
        disabled={busy}
        onClick={() => toggleLock(field)}
      >
        {locked ? <Lock size={11} /> : <Unlock size={11} />}
        <span>{locked ? "已锁" : "自动"}</span>
      </button>
    );
  };

  return (
    <div className={`pePanelRoot${compact ? " compact" : ""}`}>
      {/* Unified Hero Header */}
      <header className="peHero">
        <div className="peHeroLeft">
          {onBack && (
            <button type="button" className="iconButton peMobileBack" aria-label="返回列表" onClick={onBack}>
              <ArrowLeft size={16} />
            </button>
          )}
          <span className={`peAvatar large fam-${entity.familiarityLevel}`} aria-hidden="true">
            {avatarLetters(entity.displayName, entity.preferredAddress, entity.openId)}
          </span>
          <div className="peHeroIdentity">
            <div className="peHeroTitleRow">
              <h2 className="peHeroName">{entity.displayName || entity.openId}</h2>
              {entity.preferredAddress && <span className="peHeroAddrPill">称呼「{entity.preferredAddress}」</span>}
              <span className={`peFamTag fam-${entity.familiarityLevel}`}>{familiarityLabels[entity.familiarityLevel]}</span>
            </div>
            <div className="peHeroSubtitle">
              <span className="peHeroRoleText" title={[entity.department, entity.roleTitle].filter(Boolean).join(" · ") || ""}>
                {[entity.department, entity.roleTitle].filter(Boolean).join(" · ") || "待补充部门与岗位职责"}
              </span>
              <button
                type="button"
                className="peOpenIdBtn"
                onClick={copyOpenId}
                title={`点击复制完整 open_id：${entity.openId}`}
              >
                <span>{entity.openId.length > 18 ? `${entity.openId.slice(0, 9)}…${entity.openId.slice(-5)}` : entity.openId}</span>
                {copiedId ? <Check size={11} /> : <Copy size={11} />}
              </button>
            </div>
          </div>
        </div>

        <div className="peHeroRight">
          {!compact && (
            <div className="peStatGroup" aria-label="档案统计">
              <div className="peStatItem">
                <span className="peStatNum">{entity.interactionTurns}</span>
                <span className="peStatLabel">互动轮次</span>
              </div>
              <div className="peStatItem">
                <span className="peStatNum">{facets.length}</span>
                <span className="peStatLabel">活跃认知</span>
              </div>
              <div className="peStatItem">
                <span className="peStatNum">{memories.length}</span>
                <span className="peStatLabel">关键记忆</span>
              </div>
            </div>
          )}
          <div className="peHeroActions">
            <button type="button" className="ghostButton" disabled={busy} onClick={() => void triggerEvolve()}>
              <Sparkles size={14} /> 立即提炼
            </button>
            {subTab === "profile" && (
              <button
                type="button"
                className={dirty ? "primaryButton" : "ghostButton"}
                disabled={busy || !dirty}
                onClick={() => void saveProfile()}
              >
                <Save size={14} /> {dirty ? "保存修改" : "已保存"}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Secondary Tabs + Prompt Preview Switch */}
      <div className="peTabsBar">
        <div className="peTabs" role="tablist" aria-label="人物档案分区">
          <button type="button" role="tab" aria-selected={subTab === "profile"} className={`peTabBtn${subTab === "profile" ? " active" : ""}`} onClick={() => setSubTab("profile")}>
            身份与偏好{dirty && <span className="peDirtyHint">•</span>}
          </button>
          <button type="button" role="tab" aria-selected={subTab === "facets"} className={`peTabBtn${subTab === "facets" ? " active" : ""}`} onClick={() => setSubTab("facets")}>
            印象与记忆 <span className="peTabCount">{facets.length + memories.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={subTab === "history"} className={`peTabBtn${subTab === "history" ? " active" : ""}`} onClick={() => setSubTab("history")}>
            演进历史 <span className="peTabCount">{recentEvolutions.length}</span>
          </button>
        </div>

        <button type="button" className="ghostButton" onClick={() => setShowPreview((v) => !v)}>
          <Eye size={14} /> {showPreview ? "收起注入预览" : "对比单/群聊注入"}
        </button>
      </div>

      {/* Main Scrollable Content */}
      <div className="peScrollBody">
        <div className="peContentContainer">
          {error && <div className="error" role="alert">{error}</div>}
          {notice && <div className="notice" role="status">{notice}</div>}

          {showPreview && (
            <section className="peCard">
              <div className="peCardHeader">
                <h3 className="peCardTitle">Prompt 实际注入效果对比</h3>
                <span className="peCardHint">单轮硬上限 600 字；群聊自动屏蔽所有「仅私聊」字段、印象与记忆</span>
              </div>
              <div className="pePreviewGrid">
                <div className="pePreviewBox">
                  <div className="peFieldLabelRow">
                    <span className="peFieldLabel">单聊注入（p2p）</span>
                    <span className="peScopeChip private"><Lock size={10} /> 公共 + 仅私聊</span>
                  </div>
                  <pre>{promptPreview.privateChat || "（当前档案为空，不会注入额外提示词）"}</pre>
                </div>
                <div className="pePreviewBox">
                  <div className="peFieldLabelRow">
                    <span className="peFieldLabel">群聊注入（group）</span>
                    <span className="peScopeChip group"><Users size={10} /> 仅公共 + 本群</span>
                  </div>
                  <pre>{promptPreview.groupChat || "（当前无可公开注入内容）"}</pre>
                </div>
              </div>
            </section>
          )}

          {subTab === "profile" && (
            <>
              <section className="peCard">
                <div className="peCardHeader">
                  <h3 className="peCardTitle">基础身份</h3>
                  <span className="peCardHint">点击字段旁的锁可防止 AI 自动演进覆盖</span>
                </div>
                <div className="peGrid2">
                  <label className="peField">
                    <span className="peFieldLabelRow">
                      <span className="peFieldLabel">偏好称呼</span>
                      {renderLockToggle("preferred_address", "偏好称呼")}
                    </span>
                    <input className="peInput" disabled={busy} maxLength={24} placeholder="例如：抓凯、姊姊、男姐" value={draft.preferredAddress} onChange={(e) => setDraft({ ...draft, preferredAddress: e.target.value })} />
                  </label>
                  <label className="peField">
                    <span className="peFieldLabelRow">
                      <span className="peFieldLabel">岗位 / 职责</span>
                      {renderLockToggle("role_title", "岗位/职责")}
                    </span>
                    <input className="peInput" disabled={busy} maxLength={80} placeholder="例如：美区图文业务负责人" value={draft.roleTitle} onChange={(e) => setDraft({ ...draft, roleTitle: e.target.value })} />
                  </label>
                  <label className="peField">
                    <span className="peFieldLabelRow">
                      <span className="peFieldLabel">所属部门 / 机构</span>
                      {renderLockToggle("department", "部门")}
                    </span>
                    <input className="peInput" disabled={busy} maxLength={80} placeholder="例如：研发部、增长部" value={draft.department} onChange={(e) => setDraft({ ...draft, department: e.target.value })} />
                  </label>
                  <label className="peField">
                    <span className="peFieldLabelRow">
                      <span className="peFieldLabel">相处关系</span>
                      <span className="peScopeChip private"><Lock size={10} /> 仅私聊</span>
                      {renderLockToggle("relationship", "相处关系")}
                    </span>
                    <input className="peInput" disabled={busy} maxLength={80} placeholder="例如：核心研发搭档、外部合作方" value={draft.relationship} onChange={(e) => setDraft({ ...draft, relationship: e.target.value })} />
                  </label>
                </div>
              </section>

              <section className="peCard">
                <div className="peCardHeader">
                  <h3 className="peCardTitle">沟通风格与关注领域</h3>
                  <span className="peCardHint">若管理员为该用户配置了专属人设，冲突时以专属人设为先</span>
                </div>
                <div className="peGrid2">
                  <label className="peField">
                    <span className="peFieldLabelRow">
                      <span className="peFieldLabel">语气偏好</span>
                      {renderLockToggle("tone_preference", "语气偏好")}
                    </span>
                    <textarea className="peTextarea" rows={2} disabled={busy} maxLength={160} placeholder="例如：直接自然、可适度互损，忌客服腔" value={draft.tonePreference} onChange={(e) => setDraft({ ...draft, tonePreference: e.target.value })} />
                  </label>
                  <label className="peField">
                    <span className="peFieldLabelRow">
                      <span className="peFieldLabel">表达习惯</span>
                      {renderLockToggle("communication_style", "表达习惯")}
                    </span>
                    <textarea className="peTextarea" rows={2} disabled={busy} maxLength={200} placeholder="例如：先给结论和具体数字，偏好精简表格" value={draft.communicationStyle} onChange={(e) => setDraft({ ...draft, communicationStyle: e.target.value })} />
                  </label>
                  <div className="peField peSpan2">
                    <div className="peFieldLabelRow">
                      <span className="peFieldLabel">关注领域 / 仓库（{draft.domainTags.length}/12）</span>
                      {renderLockToggle("domain_tags", "关注领域")}
                    </div>
                    <div className="peTagsWrap">
                      {draft.domainTags.map((tag) => (
                        <span className="peDomainChip" key={tag}>
                          <span>{tag}</span>
                          <button type="button" aria-label={`移除 ${tag}`} disabled={busy} onClick={() => removeTag(tag)}>
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                      {draft.domainTags.length < 12 && (
                        <input
                          className="peTagInlineInput"
                          disabled={busy}
                          placeholder="输入标签后回车添加…"
                          value={tagInput}
                          onChange={(e) => setTagInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === ",") {
                              e.preventDefault();
                              commitTagInput();
                            }
                          }}
                          onBlur={commitTagInput}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </section>

              <section className="peCard">
                <div className="peCardHeader">
                  <div className="peFieldLabelRow">
                    <h3 className="peCardTitle">综合印象摘要</h3>
                    <span className="peScopeChip private"><Lock size={10} /> 仅私聊注入</span>
                    {renderLockToggle("summary", "综合印象摘要")}
                  </div>
                  <span className="peCardHint">{draft.summary.length} / 280</span>
                </div>
                <textarea
                  className="peTextarea"
                  rows={3}
                  disabled={busy}
                  maxLength={280}
                  placeholder="随着对话积累自动沉淀对这个人的立体理解…"
                  value={draft.summary}
                  onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                />
              </section>
            </>
          )}

          {subTab === "facets" && (
            <div className="peKnowledgeGrid">
              {/* Left Column: Multi-dimensional Facets */}
              <section className="peCard">
                <div className="peCardHeader">
                  <h3 className="peCardTitle">多维认知与避雷（{facets.length}）</h3>
                  <span className="peCardHint">红色边条为高优避雷红线</span>
                </div>
                <div className="peEntryList">
                  {facets.length === 0 && <div className="peEmpty">暂无沉淀的多维认知，将在后续对话中自动积累。</div>}
                  {facets.map((facet) => (
                    <article className={`peEntryCard dim-${facet.dimension}`} key={facet.id}>
                      <div className="peEntryTop">
                        <span className={`peDimTag dim-${facet.dimension}`}>{dimensionLabels[facet.dimension]}</span>
                        <ScopeBadge scope={facet.scope} />
                        <div className="personItemActions">
                          <button
                            type="button"
                            className={`peLockToggle${facet.lockedByOwner ? " locked" : ""}`}
                            title={facet.lockedByOwner ? "取消锁定" : "锁定防 AI 覆盖"}
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                const r = await api.updateLarkPersonFacet(openId, facet.id, { lockedByOwner: !facet.lockedByOwner });
                                setDetail(r.profile);
                              } catch (e) { setError(String(e)); } finally { setBusy(false); }
                            }}
                          >
                            {facet.lockedByOwner ? <Lock size={11} /> : <Unlock size={11} />}
                          </button>
                          <button
                            type="button"
                            className="peLockToggle"
                            title="归档删除"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                const r = await api.deleteLarkPersonFacet(openId, facet.id);
                                setDetail(r.profile);
                                onChanged?.();
                              } catch (e) { setError(String(e)); } finally { setBusy(false); }
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>
                      <p className="peEntryText">{facet.statement}</p>
                      <div className="peEntryFoot">
                        <span className="peConfWrap">
                          <span className="peConfBar"><span className="peConfFill" style={{ width: `${Math.round(facet.confidence * 100)}%` }} /></span>
                          <span>{Math.round(facet.confidence * 100)}% · 印证 {facet.evidenceCount} 次</span>
                        </span>
                        <span>{formatTime(facet.lastConfirmedAt)}</span>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="peAddForm">
                  <div className="peAddMetaRow">
                    <select className="peSelect" disabled={busy} value={newFacetDim} onChange={(e) => setNewFacetDim(e.target.value as PersonFacetDimension)}>
                      {(Object.entries(dimensionLabels) as Array<[PersonFacetDimension, string]>).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    <select className="peSelect" disabled={busy} value={newFacetScope} onChange={(e) => setNewFacetScope(e.target.value as "shared" | "private")}>
                      <option value="shared">公共可见</option>
                      <option value="private">仅私聊可见</option>
                    </select>
                  </div>
                  <div className="peAddInputRow">
                    <input className="peInput" disabled={busy} maxLength={160} placeholder="补充一条认知、偏好或避雷红线…" value={newFacetText} onChange={(e) => setNewFacetText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void handleAddFacet()} />
                    <button type="button" className="ghostButton" disabled={busy || !newFacetText.trim()} onClick={() => void handleAddFacet()}>
                      <Plus size={14} /> 添加
                    </button>
                  </div>
                </div>
              </section>

              {/* Right Column: Episodic Memories */}
              <section className="peCard">
                <div className="peCardHeader">
                  <h3 className="peCardTitle">关键互动记忆（{memories.length}）</h3>
                  <span className="peCardHint">跨会话持续保留的约定与背景</span>
                </div>
                <div className="peEntryList">
                  {memories.length === 0 && <div className="peEmpty">暂无活跃的互动记忆或约定。</div>}
                  {memories.map((mem) => (
                    <article className="peEntryCard" key={mem.id}>
                      <div className="peEntryTop">
                        <span className={`peDimTag cat-${mem.category}`}>{memoryCategoryLabels[mem.category]}</span>
                        <ScopeBadge scope={mem.scope} />
                        <div className="personItemActions">
                          <button
                            type="button"
                            className="peLockToggle"
                            title="标记已完成"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                const r = await api.updateLarkPersonMemory(openId, mem.id, { status: "resolved" });
                                setDetail(r.profile);
                                onChanged?.();
                              } catch (e) { setError(String(e)); } finally { setBusy(false); }
                            }}
                          >
                            <Check size={11} />
                          </button>
                          <button
                            type="button"
                            className="peLockToggle"
                            title="删除记忆"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                const r = await api.deleteLarkPersonMemory(openId, mem.id);
                                setDetail(r.profile);
                                onChanged?.();
                              } catch (e) { setError(String(e)); } finally { setBusy(false); }
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>
                      <p className="peEntryText">{mem.content}</p>
                      <div className="peEntryFoot">
                        <span>重要度 P{mem.importance}</span>
                        <span>{formatTime(mem.updatedAt)}</span>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="peAddForm">
                  <div className="peAddMetaRow">
                    <select className="peSelect" disabled={busy} value={newMemCat} onChange={(e) => setNewMemCat(e.target.value as PersonMemoryCategory)}>
                      {(Object.entries(memoryCategoryLabels) as Array<[PersonMemoryCategory, string]>).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    <select className="peSelect" disabled={busy} value={newMemScope} onChange={(e) => setNewMemScope(e.target.value as "private" | "shared")}>
                      <option value="private">仅私聊可见</option>
                      <option value="shared">公共可见</option>
                    </select>
                  </div>
                  <div className="peAddInputRow">
                    <input className="peInput" disabled={busy} maxLength={200} placeholder="补充一条重要约定或项目背景…" value={newMemText} onChange={(e) => setNewMemText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void handleAddMemory()} />
                    <button type="button" className="ghostButton" disabled={busy || !newMemText.trim()} onClick={() => void handleAddMemory()}>
                      <Plus size={14} /> 添加
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {subTab === "history" && (
            <section className="peCard">
              <div className="peCardHeader">
                <h3 className="peCardTitle">认知演进记录</h3>
                <span className="peCardHint">每次对话即时记录、异步提炼或管理员修改均完整留痕</span>
              </div>
              {recentEvolutions.length === 0 ? (
                <div className="peEmpty">暂无演进记录。</div>
              ) : (
                <div className="peTimeline">
                  {recentEvolutions.map((log) => (
                    <div className="peTimelineItem" key={log.id}>
                      <span className="peTimelineDot" aria-hidden="true" />
                      <div className="peEntryCard">
                        <div className="peEntryTop">
                          <span className="peDimTag dim-role">{actorLabels[log.actor] ?? log.actor}</span>
                          <span className="peCardHint">{formatTime(log.createdAt)}</span>
                        </div>
                        <ul className="peChangeList">
                          {log.changes.map((c, idx) => (
                            <li key={idx}>
                              <strong>{friendlyTarget(c.target)}</strong>
                              {c.after !== undefined ? ` → ${typeof c.after === "string" ? c.after : JSON.stringify(c.after)}` : ""}
                              {c.reason ? `（${c.reason}）` : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
