import { useCallback, useEffect, useMemo, useState } from "react";
import { Radio, Search, UserRound, X } from "lucide-react";
import { api, type FamiliarityLevel, type PersonEntityListItem } from "../api";
import { LarkRefreshButton, LarkWorkspaceHeader } from "../components/LarkWorkspaceHeader";
import { PersonGroupDigestDrawer } from "../components/PersonGroupDigestDrawer";
import { PersonProfilePanel } from "../components/PersonProfilePanel";
import "../components/personDirectory.css";

const familiarityLabels: Record<FamiliarityLevel, string> = {
  stranger: "初识",
  acquaintance: "浅识",
  familiar: "熟悉",
  close_collaborator: "深度熟人"
};

const familiarityFilters: ReadonlyArray<readonly [string, string]> = [
  ["", "全部"],
  ["close_collaborator", "深度熟人"],
  ["familiar", "熟悉"],
  ["acquaintance", "浅识"],
  ["stranger", "初识"]
];

function personInitials(item: PersonEntityListItem): string {
  const label = (item.preferredAddress.trim() || item.displayName.trim() || item.openId).replace(/^ou_/, "");
  return [...label].slice(0, 2).join("").toUpperCase();
}

export function LarkPersonsPage() {
  const [items, setItems] = useState<PersonEntityListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [familiarity, setFamiliarity] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [showDetailMobile, setShowDetailMobile] = useState(false);
  const [digestDrawerOpen, setDigestDrawerOpen] = useState(false);
  const [personEntityEnabled, setPersonEntityEnabled] = useState<boolean | null>(null);
  const [toggling, setToggling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const settingsRes = await api.settings();
      const enabled = settingsRes.larkRuntimeControls?.personEntityEnabled ?? null;
      setPersonEntityEnabled(enabled);
      if (enabled === false) {
        setItems([]);
        setSelectedId("");
        return;
      }
      const res = await api.larkPersons({ limit: 200 });
      setItems(res.items);
      setSelectedId((cur) => (cur && res.items.some((x) => x.openId === cur) ? cur : res.items[0]?.openId ?? ""));
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const togglePersonEntity = useCallback(async (next: boolean) => {
    setToggling(true);
    setError("");
    try {
      await api.updateLarkRuntimeControls({ personEntityEnabled: next });
      setPersonEntityEnabled(next);
      if (!next) {
        setDigestDrawerOpen(false);
        setItems([]);
        setSelectedId("");
      } else {
        await load();
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setToggling(false);
    }
  }, [load]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (familiarity && item.familiarityLevel !== familiarity) return false;
      if (!q) return true;
      const haystack = [
        item.openId,
        item.displayName,
        item.preferredAddress,
        item.roleTitle,
        item.department,
        item.relationship,
        item.summary,
        ...item.domainTags
      ].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [items, query, familiarity]);

  const selected = useMemo(
    () => filtered.find((x) => x.openId === selectedId) ?? items.find((x) => x.openId === selectedId) ?? filtered[0] ?? null,
    [filtered, items, selectedId]
  );

  const activeCount = useMemo(() => items.filter((x) => x.interactionTurns > 0 || x.activeFacetCount > 0).length, [items]);

  return (
    <section className="page larkWorkspacePage pePage">
      <LarkWorkspaceHeader
        title={`人物档案 · ${items.length} 人（${activeCount} 位已沉淀）`}
        icon={<UserRound size={18} aria-hidden="true" />}
        actions={
          <div className="inlineActions">
            {typeof personEntityEnabled === "boolean" && (
              <button
                type="button"
                className={personEntityEnabled ? "ghostButton" : "primaryButton"}
                disabled={toggling || loading}
                onClick={() => void togglePersonEntity(!personEntityEnabled)}
              >
                {toggling ? "切换中…" : personEntityEnabled ? "关闭人物档案" : "开启人物档案"}
              </button>
            )}
            <button
              type="button"
              className="ghostButton"
              disabled={personEntityEnabled === false}
              onClick={() => setDigestDrawerOpen(true)}
            >
              <Radio size={14} aria-hidden="true" /> 群聊旁观沉淀
            </button>
            <LarkRefreshButton label={loading ? "刷新中…" : "刷新"} disabled={loading || toggling} onClick={() => void load()} />
          </div>
        }
      />

      <div className={`peShell${showDetailMobile ? " showDetail" : ""}`}>
        <aside className="peSidebar" aria-label="人物实体列表">
          <div className="peSearchWrap">
            <div className="peSearchBox">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                placeholder="搜索姓名、称呼、部门或领域…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="搜索人物实体"
              />
              {query && (
                <button type="button" className="peSearchClear" aria-label="清空搜索" onClick={() => setQuery("")}>
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="peFilterRow" role="tablist" aria-label="熟悉度筛选">
            {familiarityFilters.map(([value, label]) => (
              <button
                key={value || "all"}
                type="button"
                role="tab"
                aria-selected={familiarity === value}
                className={`peFilterPill${familiarity === value ? " active" : ""}`}
                onClick={() => setFamiliarity(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="peList">
            {loading && items.length === 0 ? (
              <div className="peEmpty" role="status">正在加载人物档案…</div>
            ) : personEntityEnabled === false ? (
              <div className="peEmpty" role="status">
                人物档案当前未开启
                <div style={{ marginTop: 8 }}>
                  <button type="button" className="primaryButton" disabled={toggling} onClick={() => void togglePersonEntity(true)}>
                    {toggling ? "开启中…" : "立即开启"}
                  </button>
                </div>
              </div>
            ) : error ? (
              <div className="peEmpty" role="alert">
                {error}
                <div style={{ marginTop: 8 }}>
                  <button type="button" className="ghostButton" onClick={() => void load()}>重试</button>
                </div>
              </div>
            ) : filtered.length === 0 ? (
              <div className="peEmpty">没有匹配的人物实体</div>
            ) : (
              filtered.map((item) => {
                const isSelected = selected?.openId === item.openId;
                const showAlias = Boolean(item.preferredAddress && item.preferredAddress !== item.displayName);
                const subText = [item.department, item.roleTitle].filter(Boolean).join(" · ") || item.openId;
                return (
                  <button
                    key={item.openId}
                    type="button"
                    className={`peRow${isSelected ? " active" : ""}`}
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => {
                      setSelectedId(item.openId);
                      setShowDetailMobile(true);
                    }}
                  >
                    <span className={`peAvatar fam-${item.familiarityLevel}`} aria-hidden="true">
                      {personInitials(item)}
                    </span>
                    <span className="peRowBody">
                      <span className="peRowTop">
                        <span className="peRowNameGroup">
                          <span className="peRowName">{item.displayName || item.openId}</span>
                          {showAlias && <span className="peRowAlias">{item.preferredAddress}</span>}
                        </span>
                        <span className={`peFamTag fam-${item.familiarityLevel}`}>
                          {item.interactionTurns > 0 ? `${item.interactionTurns}轮` : familiarityLabels[item.familiarityLevel]}
                        </span>
                      </span>
                      <span className="peRowBottom">
                        <span className="peRowSub">{subText}</span>
                        <span className="peRowCounts">{item.activeFacetCount}认 · {item.activeMemoryCount}记</span>
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <section className="peWorkspace" aria-label="人物档案详情">
          {selected ? (
            <PersonProfilePanel
              key={selected.openId}
              openId={selected.openId}
              onBack={() => setShowDetailMobile(false)}
              onChanged={() => void load()}
            />
          ) : personEntityEnabled === false ? (
            <div className="peEmpty">
              <UserRound size={28} aria-hidden="true" />
              <p>人物档案与群聊旁观沉淀默认关闭，开启后将实时生效（无需重启），已有档案数据会自动保留。</p>
              <button type="button" className="primaryButton" disabled={toggling} onClick={() => void togglePersonEntity(true)}>
                {toggling ? "开启中…" : "开启人物档案"}
              </button>
            </div>
          ) : (
            <div className="peEmpty">
              <UserRound size={28} aria-hidden="true" />
              <p>选择左侧任意飞书用户以查看或编辑人物档案</p>
            </div>
          )}
        </section>
      </div>
      {digestDrawerOpen && (
        <PersonGroupDigestDrawer
          onClose={() => setDigestDrawerOpen(false)}
          onDigested={() => void load()}
        />
      )}
    </section>
  );
}
