import { createHash } from "node:crypto";
import { config } from "./config.js";
import { addJobEvent, db, prReviewKey, type IssueRow } from "./db.js";

// Coverage is separate from a negative verdict or a missing test run.
const incomplete = [
  /(?:审查|评审|复审|差异|增量|覆盖|审阅).{0,12}(?:未完成|未审完|尚未覆盖|未覆盖全|待完成|不完整|仍待|待补齐|未完毕)/,
  /(?:未完成|尚未|未能|仍需|需要进一步|需继续|暂无法).{0,12}(?:覆盖全部|覆盖完整|审查|评审|复审|人工复核)/,
  /(?:暂不|尚不|不能|无法).{0,10}(?:给出|作出|得出).{0,8}结论|仅(?:完成|审查|评审)了?部分|覆盖未完|评审中/,
  /(?:^|[：:\s])(?:needs_review|blocked|incomplete)(?:$|[.。\s])|partial review|review (?:is )?not complete/i
];

function meaningful(value: string): boolean {
  const text = value.replace(/[\s\p{P}\p{S}]/gu, "");
  return !!text && !/^(?:todo|tbd|na|null|none|待定|待补充|待确认|略|未填写|占位符?|暂无|空|同上)$/i.test(text);
}

export function validateReview(body: string, record: Record<string, unknown>, head: string) {
  const { verdict } = record;
  // Accept the legacy spelling only as a local draft, never as proof of publication.
  if ((record.state !== "local" && record.state !== "completed") || record.review_complete !== true ||
      record.posted !== false || record.posted_comment_url || record.head_sha !== head ||
      (verdict !== "comment" && verdict !== "approve" && verdict !== "request_changes") ||
      (record.status !== undefined && record.status !== "completed" && record.status !== "local") ||
      incomplete.some(pattern => pattern.test(body) || pattern.test(String(record.summary ?? "")))) {
    throw new Error("Review incomplete, stale or not a local draft");
  }
  const text = body.replace(/\r\n?/g, "\n").trim();
  if (/<!--|^\s*(?:~~~|\x60{3})|<位置|<关键检查|(?:待填写|待补充|占位符|列出具体检查及结果|逐项写明严重度)/im.test(text)) {
    throw new Error("Review contains placeholders or hidden content");
  }
  const standard = /^## 评审结论[ \t]*\n([\s\S]*?)^## 问题[ \t]*\n([\s\S]*?)^## 验证情况[ \t]*\n([\s\S]*)$/m.exec(text);
  const compact = record.tiny === true && !text.includes("\n")
    ? /^评审结论[：:](.*?)问题[：:](.*?)验证情况[：:](.*)$/.exec(text) : null;
  const sections = standard ?? compact;
  if (!sections || sections[0] !== text || sections.slice(1).some(section => /^##\s/m.test(section) || !meaningful(section))) {
    throw new Error("Expected 评审结论, 问题 and 验证情况 with content in order");
  }
  const [, conclusion, findings, checks] = sections;
  const revision = conclusion.match(/\b[a-f0-9]{7,64}\b/gi)?.some(sha => head.startsWith(sha.toLowerCase()));
  if (!revision || !/(?:阻塞|修改|通过|合并|未发现|无问题|批准|建议|需修复|需调整)/.test(conclusion) ||
      !/(?:审查|范围|全量|增量|完整|复审|检查|变更|diff|\.\.)/i.test(conclusion) ||
      !/(?:检查|验证|核对|审阅|审查|测试|运行|执行|对照|比对|确认|阅读|跑|test|diff)/i.test(checks) ||
      !/(?:通过|失败|符合|一致|发现|正常|未见|无误|不变|未运行|未执行|未跑|未重跑|异常|成功|覆盖|未验证|未测试|未做|passed|failed)/i.test(checks) ||
      (verdict === "request_changes" && /^(无|没有|无问题|未发现问题|无阻塞问题)[。.!！]?$/.test(findings.trim())) ||
      /^(问题|略|待查|待补|无结论|暂无结论|不详|未知|无内容|见上|同上|省略|占位)[。.!！]?$/.test(findings.trim())) {
    throw new Error("Missing verdict, scope, current revision, finding or verification result");
  }
  return verdict;
}

export function postedCommentMatchesIssue(commentUrl: string, issueUrl: string | null, baseUrls: string[]): boolean {
  return samePull(commentUrl, issueUrl, baseUrls, true);
}

function samePull(commentUrl: string, issueUrl: string | null, baseUrls: string[], requireComment = false): boolean {
  if (!issueUrl) return false;
  try {
    const comment = new URL(commentUrl);
    const issue = new URL(issueUrl);
    const valid = (url: URL) => ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
    if (!valid(comment) || !valid(issue) || (requireComment && !/^#issuecomment-[1-9]\d*$/.test(comment.hash))) return false;
    const pathname = (url: URL) => url.pathname.replace(/\/+$/, "");
    const isPrPath = (value: string) => /\/[^/]+\/[^/]+\/pulls\/[1-9]\d*$/.test(value);
    if (comment.origin === issue.origin && pathname(comment) === pathname(issue)) return isPrPath(pathname(issue));

    // Configured entry points may include different reverse-proxy mount paths.
    const bases = baseUrls.flatMap((value) => {
      try {
        const base = new URL(value);
        return valid(base) && !base.search && !base.hash ? [base] : [];
      } catch { return []; }
    }).sort((a, b) => pathname(b).length - pathname(a).length);
    const relativePrPath = (url: URL): string | null => {
      const base = bases.find((candidate) => url.origin === candidate.origin && pathname(url).startsWith(`${pathname(candidate)}/`));
      if (!base) return null;
      const relative = pathname(url).slice(pathname(base).length);
      return /^\/[^/]+\/[^/]+\/pulls\/[1-9]\d*$/.test(relative) ? relative : null;
    };
    const expected = relativePrPath(issue);
    return expected !== null && relativePrPath(comment) === expected;
  } catch { return false; }
}

// Keep the claim across restarts and retries (which allocate a new job ID).
// Only replay the GET if we saved a comment ID for the exact same draft.
function claim(jobId: number, key: string, prefix: string, marker: string): number | null {
  return db.transaction(() => {
    const current = db.prepare(`
      SELECT i.id FROM pr_review_runs r JOIN repair_jobs j ON j.id = r.job_id
      JOIN issues i ON i.id = r.issue_id
      WHERE j.id = ? AND r.review_key = ? AND j.status = 'running'
        AND r.status = 'running' AND i.head_sha = r.head_sha
    `).get(jobId, key) as { id: number } | undefined;
    if (!current) throw new Error("Review cancelled, superseded or stale");
    const prior = db.prepare(`
      SELECT message FROM job_events WHERE job_id IN (SELECT id FROM repair_jobs WHERE issue_id = ?)
        AND instr(message, ?) = 1 ORDER BY id DESC LIMIT 1
    `).get(current.id, prefix) as { message: string } | undefined;
    if (prior) {
      const id = prior.message.slice(marker.length + 1);
      if (!prior.message.startsWith(marker + " ") || !/^[1-9]\d*$/.test(id)) {
        throw new Error("Previous publication uncertain. Verify manually before retrying");
      }
      return Number(id);
    }
    addJobEvent(jobId, "info", marker);
    return null;
  }).immediate();
}

export async function publishReview(issue: IssueRow, jobId: number, body: string): Promise<string> {
  const key = prReviewKey(issue);
  const { giteaBaseUrl: base, giteaToken: token, giteaFetchTimeoutMs } = config;
  const bases = [...config.giteaBaseUrls, base];
  const number = issue.external_id;
  const repo = [issue.repo_owner, issue.repo_name].map(encodeURIComponent).join("/");
  const target = base + "/" + repo + "/pulls/" + number;
  if (!key || !base || !token || !/^[1-9]\d*$/.test(number) ||
      !samePull(target, issue.url, bases)) {
    throw new Error("Missing or mismatched Gitea review target");
  }
  async function request(resource: string, post?: string) {
    const response = await fetch(base + "/api/v1/repos/" + repo + resource, {
      method: post ? "POST" : "GET",
      headers: { Authorization: "token " + token, "Content-Type": "application/json" },
      body: post ? JSON.stringify({ body: post }) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(giteaFetchTimeoutMs > 0 ? giteaFetchTimeoutMs : 15000)
    });
    if (!response.ok) throw new Error("Gitea review HTTP " + response.status);
    return await response.json();
  }
  const pull = await request("/pulls/" + number);
  if (pull.head?.sha !== issue.head_sha || pull.state !== "open" || String(pull.number) !== number) {
    throw new Error("Gitea pull request closed, mismatched or stale");
  }
  const prefix = "Forge review POST " + key + " ";
  const marker = prefix + createHash("sha256").update(body).digest("hex");
  let id = claim(jobId, key, prefix, marker);
  if (id === null) {
    const created = await request("/issues/" + number + "/comments", body);
    if (!Number.isSafeInteger(created.id) || created.id <= 0) throw new Error("Missing Gitea comment ID");
    id = created.id;
    addJobEvent(jobId, "info", marker + " " + id);
  }
  const comment = await request("/issues/comments/" + id);
  if (comment.id !== id || typeof comment.body !== "string" || comment.body.trim() !== body ||
      typeof comment.html_url !== "string" || !comment.html_url.endsWith("#issuecomment-" + id) ||
      !postedCommentMatchesIssue(comment.html_url, target, bases)) {
    throw new Error("Gitea comment readback mismatch");
  }
  return comment.html_url;
}
