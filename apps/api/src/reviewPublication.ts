import { createHash } from "node:crypto";
import { config } from "./config.js";
import { addJobEvent, db, prReviewKey, type IssueRow } from "./db.js";

export function normalizeReviewBody(body: string): string {
  return body.replace(/\r\n?/g, "\n").trim();
}

// Status words in findings and logs often describe the software under review.
function incompleteConclusion(value: string): boolean {
  return /(?:^|[。；\n])\s*(?:评审状态[：:]\s*)?(?:needs_review|blocked|incomplete)(?=$|[\s。，；.!])/i.test(value)
    || /(?:暂不|尚不|不能|无法).{0,10}(?:给出|作出|得出).{0,8}结论|仅(?:完成|审查|评审)了?部分|暂无法完成评审|partial review/i.test(value)
    || /^(?:未完成|尚未完成|待完成|评审中|审查中|需要进一步人工审查)/.test(value.trim());
}

function explicitlyPartial(value: string): boolean {
  const prose = value.replace(/\x60[^\x60\n]*\x60/g, "");
  if (/\bthis review is (?:incomplete|partial|not complete)\b/i.test(prose)) return true;
  return prose.split(/[。；，！？\n]|(?=本次|本轮|此次)/).some(clause => {
    // Require the review itself as the subject. A test or product can have incomplete coverage.
    const statement = clause.trim().replace(/^(?:[-*]\s+)?(?:本次|本轮|此次|当前)?/, "");
    return /^(?:完整|全量|增量|代码)?(?:评审|审查|复审|审阅)(?:本身|工作|任务|范围|进度)?[：:\s]*(?:仍|尚|还)?(?:未完成|未审完|待完成|不完整|待补齐|未完毕|未覆盖全)/.test(statement)
      || /^(?:尚未|未能|没有|未)覆盖(?:全部|完整)的?(?:增量|差异|变更|diff)/i.test(statement)
      || /^(?:仍|尚|还)?(?:未完成|未能完成|仅完成部分)(?:全部|完整|全量|增量)?(?:审查|评审|复审|审阅)/.test(statement);
  });
}

function meaningful(value: string): boolean {
  const text = value.replace(/[\s\p{P}\p{S}]/gu, "");
  return !!text && !/^(?:todo|tbd|na|null|none|待定|待补充|待确认|略|未填写|占位符?|空|同上)$/i.test(text);
}

function reviewSections(text: string, tiny: boolean) {
  if (tiny && text.startsWith("评审结论") && !/\n[ \t]*(?:\n|\x60{3,}|~{3,})/.test(text)) {
    const paragraph = text.replace(/\n/g, " ");
    const compact = /^评审结论[：:](.*?)(?<=[\s。.!！?？；;])问题[：:](.*?)(?<=[\s。.!！?？；;])验证情况[：:](.*)$/.exec(paragraph);
    if (compact) return { sections: compact.slice(1), prose: compact.slice(1).join("\n") };
  }

  const headings = ["## 评审结论", "## 问题", "## 验证情况"];
  const sections: string[] = [];
  const prose: string[] = [];
  let fence = "";
  for (const line of text.split("\n")) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) {
        fence = "";
      } else {
        sections[sections.length - 1] += line + "\n";
      }
      continue;
    }
    if (marker) {
      if (sections.length < 2) throw new Error("Unexpected fence outside findings or verification");
      fence = marker[1];
    } else if (/^##\s/.test(line)) {
      if (line.trimEnd() !== headings[sections.length]) throw new Error("Unexpected review heading");
      sections.push("");
    } else {
      if (!sections.length) throw new Error("Expected 评审结论 first");
      prose.push(line);
      sections[sections.length - 1] += line + "\n";
    }
  }
  if (fence) throw new Error("Unclosed review code fence");
  return { sections, prose: prose.join("\n") };
}

export function validateReview(body: string, record: Record<string, unknown>, head: string) {
  const { verdict } = record;
  // Accept the legacy spelling only as a local draft, never as proof of publication.
  if ((record.state !== "local" && record.state !== "completed") || record.review_complete !== true ||
      record.posted !== false || record.posted_comment_url || record.head_sha !== head ||
      (verdict !== "comment" && verdict !== "approve" && verdict !== "request_changes") ||
      (record.status !== undefined && record.status !== "completed" && record.status !== "local")) {
    throw new Error("Review incomplete, stale or not a local draft");
  }
  const { sections, prose } = reviewSections(normalizeReviewBody(body), record.tiny === true);
  if (sections.length !== 3 || !sections.every(meaningful)) {
    throw new Error("Expected 评审结论, 问题 and 验证情况 with content in order");
  }
  if (/<!--|<位置|<关键检查|(?:待填写|待补充|占位符|列出具体检查及结果|逐项写明严重度)/i.test(prose)) {
    throw new Error("Review contains placeholders or hidden content");
  }
  const [conclusion, findings, checks] = sections;
  const summary = String(record.summary ?? "");
  if (incompleteConclusion(conclusion) || explicitlyPartial(prose) || explicitlyPartial(summary)) {
    throw new Error("Review coverage incomplete");
  }
  const revision = conclusion.match(/\b[a-f0-9]{7,64}\b/gi)?.some(sha => head.startsWith(sha.toLowerCase()));
  if (!revision || !/(?:阻塞|修改|通过|合并|未发现|无问题|批准|建议|需修复|需调整)/.test(conclusion) ||
      !/(?:审查|范围|全量|增量|完整|复审|检查|变更|diff|\.\.)/i.test(conclusion) ||
      !/(?:检查|验证|核对|审阅|审查|测试|运行|执行|对照|比对|确认|阅读|跑|test|diff)/i.test(checks) ||
      !/(?:通过|失败|符合|一致|发现|正常|未见|无误|不变|未运行|未执行|未跑|未重跑|异常|成功|覆盖|未验证|未测试|未做|passed|failed)/i.test(checks) ||
      (verdict === "request_changes" && /^(无|暂无|没有|无问题|未发现问题|无阻塞问题)[。.!！]?$/.test(findings.trim())) ||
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

export async function publishReview(issue: IssueRow, jobId: number, draft: string): Promise<string> {
  const body = normalizeReviewBody(draft);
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
  if (comment.id !== id || typeof comment.body !== "string" || normalizeReviewBody(comment.body) !== body ||
      typeof comment.html_url !== "string" || !comment.html_url.endsWith("#issuecomment-" + id) ||
      !postedCommentMatchesIssue(comment.html_url, target, bases)) {
    throw new Error("Gitea comment readback mismatch");
  }
  return comment.html_url;
}
