import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

const tones: Record<string, string> = {
  reviewing: "running", handling: "running", reconsidering: "running", sending: "running",
  researching: "running", executing: "running", delivering: "running",
  needs_owner: "stale", awaiting_auth: "stale", send_unknown: "stale",
  operation_unknown: "stale", delivery_unknown: "stale", waiting_source: "stale", claimed: "stale",
  ready: "open", open: "open", sent: "done", owner_replied: "done", delivered: "done", forwarded: "done"
};

export function InboxRecord({ title, meta, preview, status, label, children }: {
  title: string; meta: ReactNode; preview: string; status: string; label: string; children: ReactNode;
}) {
  return <details className="inboxRecord">
    <summary className="inboxRecordSummary">
      <span className="inboxRecordTitle"><strong>{title}</strong><small>{meta}</small></span>
      <span className="inboxRecordPreview">{preview || "无消息文字"}</span>
      <span className={`badge ${tones[status] ?? "neutral"}`}>{label}</span>
      <ChevronRight className="inboxRecordChevron" size={16} aria-hidden="true" />
    </summary>
    <div className="inboxRecordBody">{children}</div>
  </details>;
}
