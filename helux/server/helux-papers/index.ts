// helux-papers — reads a client's credit reports, tax returns and bank statements once, so Helix can answer on a call.
// Called only by the database (signed). Returns counts, never what a file says. Changes nothing in PREPHUB.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { KINDS, system, tidy } from "./read.ts";
// deno-lint-ignore-file no-explicit-any
const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const MODEL = "claude-sonnet-5-5";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "POST" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const [stamp, sig] = (req.headers.get("x-helux-signature") ?? "").split(".");
  const { data: secret } = await db.rpc("prephub_contacts_broker_key");
  if (typeof secret !== "string" || !secret || !/^[0-9a-f]{64}$/.test(sig ?? "") || !(Math.abs(Date.now() - Number(stamp)) < 120000)) return reply({ error: "no" }, 401);
  const enc = new TextEncoder(), k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  if (!await crypto.subtle.verify("HMAC", k, Uint8Array.from(sig.match(/../g)!, x => parseInt(x, 16)), enc.encode("helux-papers:" + stamp))) return reply({ error: "no" }, 401);
  const key = Deno.env.get("ANTHROPIC_API_KEY") || Deno.env.get("HELUX_API_KEY");
  if (!key) return reply({ error: "no key" }, 503);

  const { data: todo, error } = await db.rpc("helux_papers_take");
  if (error) return reply({ error: error.message }, 500);
  const work = async (p: any) => {
    let facts: any = null, why = "";
    try {
      const link = await db.storage.from(p.bucket).createSignedUrl(p.path, 300); if (link.error) throw new Error("open");
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal: AbortSignal.timeout(130000), headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: 16000, system: system(p.kind), output_config: { format: { type: "json_schema", schema: KINDS[p.kind].schema } },
          messages: [{ role: "user", content: [{ type: p.mime === "application/pdf" ? "document" : "image", source: { type: "url", url: link.data.signedUrl } }, { type: "text", text: "Read this file." }] }] }) });
      const o = await r.json().catch(() => null);
      if (!r.ok) throw new Error(`${r.status} ${o?.error?.type ?? ""} ${String(o?.error?.message ?? "").slice(0, 140)}`);
      if (o.stop_reason !== "end_turn") throw new Error("stopped: " + o.stop_reason);
      facts = tidy(JSON.parse(o.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("")));
    } catch (e) { why = String((e as Error)?.message ?? e).slice(0, 200); console.warn(JSON.stringify({ event: "helux_papers_failed", kind: p.kind, why })); }
    await db.from("helux_paper_reads").update({ facts, problem: why || null, read_at: facts ? new Date().toISOString() : null }).eq("document_id", p.document_id);
    return !!facts;
  };
  const job = Promise.all((todo ?? []).map(work)).then(a => { const n = a.filter(Boolean).length; if (a.length) console.info(JSON.stringify({ event: "helux_papers", read: n, failed: a.length - n })); });
  (globalThis as any).EdgeRuntime?.waitUntil ? (globalThis as any).EdgeRuntime.waitUntil(job) : await job;
  return reply({ taken: todo?.length ?? 0 }, 202);
});
