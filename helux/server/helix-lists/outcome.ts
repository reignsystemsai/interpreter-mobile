/** Past this, a list that never started is not sent at all. */
export const TOO_LATE = 60 * 60000;
export type Action = { status: string; updated_at: string; result?: { summary?: string; call_status?: string } | null };
/** What to tell Doug about a call, from Daisy's record. Nothing yet = still going. Never claims more than the record shows. */
export function outcome(a: Action, age: number, now = Date.now()): { status: string; result: string } | undefined {
  const cs = a.result?.call_status, summary = a.result?.summary?.trim() ?? "", written = !!summary && !/^Call (?:queued|submitted)/i.test(summary);
  if (cs === "no-answer") return { status: "no_answer", result: "No answer. It rang and nobody picked up." };
  if (cs === "busy") return { status: "no_answer", result: "The line was busy. They didn't get the message." };
  if (cs === "failed" || cs === "canceled") return { status: "failed", result: "The call didn't go through." };
  if (a.status === "completed") {
    if (written) return { status: "done", result: summary };
    return now - Date.parse(a.updated_at) > 90000 ? { status: "done", result: "The call was answered and ended. Daisy didn't write up what was said." } : undefined;
  }
  if (["needs_review", "failed", "cancelled", "draft"].includes(a.status)) {
    // A call just handed over can look unfinished for a moment.
    if (a.status === "draft" && age < 180000) return;
    return { status: "failed", result: written ? "The call wasn't confirmed. " + summary : "The call didn't go through." };
  }
  return age > 35 * 60000 ? { status: "unsure", result: "I lost track of this call, so I can't say how it ended." } : undefined;
}
