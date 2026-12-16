// helux-crm — Helux's business brain for PREPHUB (DPA Help Center CRM).
// Owner-only. Answers spoken questions like "how many DPA ready leads do we have?",
// "has Daisy called those clients?", "read me the transcripts", and hands the app a
// call list when Doug says "start calling them". Read-only: it never changes CRM records.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = Deno.env.get("HELUX_CRM_MODEL") || "gpt-6-luna";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (v: unknown, s = 200) => new Response(JSON.stringify(v), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

type Lead = { id: string; name: string; phone: string | null; score: number | null; track: string | null; route: string | null; state: string | null };

const GROUPS: Record<string, string> = {
  dpa_ready: "100% ready / DPA track — ready to start an application",
  prephub: "PREPHUB track — still preparing (below 100%)",
  application_started: "started the application",
  all: "every active lead",
};

async function activeLeads(): Promise<(Lead & { app: boolean; created: string })[]> {
  const { data: leads, error } = await db.from("prephub_leads")
    .select("id,first_name,last_name,phone,current_readiness_score,nurture_track,route,assessment,created_at").limit(1000);
  if (error) throw error;
  const { data: ops } = await db.from("lead_operations").select("lead_id,deleted_at,archived_at,app_started,application_submitted_at");
  const opById = new Map((ops ?? []).map((o: any) => [o.lead_id, o]));
  return (leads ?? []).filter((l: any) => { const o: any = opById.get(l.id); return !o || (!o.deleted_at && !o.archived_at); })
    .map((l: any) => {
      const o: any = opById.get(l.id);
      return {
        id: l.id, name: [l.first_name, l.last_name].filter(Boolean).join(" ") || "Unnamed lead", phone: l.phone,
        score: l.current_readiness_score, track: l.nurture_track, route: l.route,
        state: l.assessment?.state ?? l.assessment?.answers?.state ?? null,
        app: Boolean(o?.app_started || o?.application_submitted_at), created: l.created_at,
      };
    });
}
function inGroup(l: Awaited<ReturnType<typeof activeLeads>>[number], group: string) {
  const ready = l.track === "dpa" || (l.score ?? 0) >= 100 || l.route === "qualified_begin_application";
  if (group === "dpa_ready") return ready;
  if (group === "prephub") return !ready;
  if (group === "application_started") return l.app;
  return true;
}
const brief = (l: any) => ({ id: l.id, name: l.name, phone: l.phone, readiness: l.score, track: l.track, application_started: l.app });

async function callsFor(ids: string[]) {
  const { data, error } = await db.from("daisy_crm_actions").select("lead_id,status,result,created_at")
    .eq("kind", "call").in("lead_id", ids).order("created_at", { ascending: false }).limit(1000);
  if (error) throw error;
  return data ?? [];
}

const tools = [
  { type: "function", name: "count_leads", description: "Count PREPHUB leads in a group. Groups: " + JSON.stringify(GROUPS),
    parameters: { type: "object", additionalProperties: false, properties: { group: { type: "string", enum: Object.keys(GROUPS) } }, required: ["group"] } },
  { type: "function", name: "list_leads", description: "List PREPHUB leads in a group (name, phone, readiness). Use for 'who are they'.",
    parameters: { type: "object", additionalProperties: false, properties: { group: { type: "string", enum: Object.keys(GROUPS) }, limit: { type: "integer" } }, required: ["group", "limit"] } },
  { type: "function", name: "find_lead", description: "Find leads by spoken name.",
    parameters: { type: "object", additionalProperties: false, properties: { name: { type: "string" } }, required: ["name"] } },
  { type: "function", name: "daisy_calls", description: "Whether Daisy (the AI caller) has called these leads, when, how it went (status, outcome, summary). Pass lead ids.",
    parameters: { type: "object", additionalProperties: false, properties: { lead_ids: { type: "array", items: { type: "string" } } }, required: ["lead_ids"] } },
  { type: "function", name: "read_transcripts", description: "Queue the full transcript of Daisy's most recent call with each lead to be READ ALOUD to Doug. Use when he asks to hear/read transcripts.",
    parameters: { type: "object", additionalProperties: false, properties: { lead_ids: { type: "array", items: { type: "string" } } }, required: ["lead_ids"] } },
  { type: "function", name: "start_dialing", description: "Hand Doug's phone a call list so it dials these leads one after another (Doug talks to each). Use when he says to call them.",
    parameters: { type: "object", additionalProperties: false, properties: { lead_ids: { type: "array", items: { type: "string" } } }, required: ["lead_ids"] } },
];

const SYSTEM = [
  "You are Helux, Doug Thompson's voice-first business phone assistant. Doug runs DPA Help Center; PREPHUB is his CRM of first-time homebuyer leads; Daisy is his AI caller.",
  "Answer in one or two short spoken sentences, warm and confident, no lists, no markdown, no IDs. Say numbers naturally.",
  "Always use the tools for anything about leads, Daisy, calls or transcripts — never guess. 'Those clients' / 'them' means the leads in the conversation context.",
  "When Doug says to call them, call start_dialing and reply like: 'Calling Maria Lopez first.' When he asks for transcripts, call read_transcripts and reply like: 'Here's Daisy's call with Maria.'",
  "If a lead has no phone number, say so. If Daisy hasn't called someone, say so plainly.",
].join(" ");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await db.auth.getUser(token);
  if (!u?.user) return json({ error: "Sign in required" }, 401);
  const { data: member } = await db.from("manager_members").select("role,active").eq("user_id", u.user.id).maybeSingle();
  if (!member?.active || member.role !== "owner") return json({ error: "Owner only" }, 403);

  const body = await req.json().catch(() => ({}));
  // Customers list for Helux's Contacts → Customers (PREPHUB leads with a phone number).
  if (body.action === "customers") {
    // CRM | PREPHUB card groups, using the Manager's own rules so phone and Manager always match:
    // DPA ready (100% / DPA track), Engaged (prephub_manager_engagement), New (everyone else).
    // Top priorities and Buyer ready: rules still to come from Doug (null until then).
    const all = (await activeLeads()).filter(l => l.phone);
    const { data: eng } = await db.rpc("prephub_manager_engagement");
    const engaged = new Set((eng ?? []).filter((e: any) => e.engaged).map((e: any) => e.id));
    return json({ customers: all.map(l => {
      const dpa = inGroup(l, "dpa_ready"), isEngaged = engaged.has(l.id);
      return { id: l.id, name: l.name, phone: l.phone, ready: dpa,
        groups: { dpa_ready: dpa, engaged: isEngaged, new: !dpa && !isEngaged, top_priorities: null, buyer_ready: null } };
    }) });
  }
  // ── AI-assisted business calls (Helux business mode) ──
  // The call listener sends short audio pieces to transcribe, asks for live coaching every so often, and asks
  // for the notes when the call ends. The app emails the notes as a PDF. Owner only (same sign-in as above).
  const aiKey = Deno.env.get("OPENAI_API_KEY") || Deno.env.get("OPENAI_KEY");
  if (body.action === "call_transcribe") {
    if (!aiKey || !body.audio) return json({ text: "" });
    const bytes = Uint8Array.from(atob(String(body.audio)), c => c.charCodeAt(0));
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: "audio/wav" }), "piece.wav");
    form.append("model", "gpt-4o-mini-transcribe");
    const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST",
      headers: { authorization: "Bearer " + aiKey }, body: form, signal: AbortSignal.timeout(30000) });
    if (!r.ok) return json({ text: "" });
    return json({ text: String((await r.json()).text ?? "").trim() });
  }
  if (body.action === "call_live" || body.action === "call_summary") {
    const transcript = String(body.transcript || "").slice(-24000);
    const names = String(body.names || "Doug and the other person");
    const today = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "America/New_York" });
    if (!aiKey || !transcript) return json({});
    const live = body.action === "call_live";
    const ask = [
      `You are Helux's business-call assistant: a sharp, Harvard-MBA-level business advisor quietly listening to a phone call between ${names}. Today is ${today}.`,
      live
        ? "Give at most ONE short, useful coaching tip for the phone's owner right now (marketing angle, partnership idea, a question to ask, a point to clarify) — under 18 words, or empty if nothing is worth saying. Also list any dates/times agreed or mentioned that belong on a calendar (title + ISO 8601 start, America/New_York; omit if unclear), and up to 3 key points so far."
        : "The call is over. Write concise notes: a 2-3 sentence summary, key points, dates/times to schedule (title + ISO 8601 start, America/New_York; omit if unclear), notes worth keeping (names, numbers, amounts, commitments), and clear next steps.",
      "Be concise. Never give legal, medical, tax or investment advice; suggest the right professional instead. Only use what was actually said.",
    ].join(" ");
    const dates = { type: "array", items: { type: "object", additionalProperties: false, properties: { title: { type: "string" }, when: { type: "string" } }, required: ["title", "when"] } };
    const list = { type: "array", items: { type: "string" } };
    const schema = live
      ? { type: "object", additionalProperties: false, properties: { tip: { type: "string" }, dates, points: list }, required: ["tip", "dates", "points"] }
      : { type: "object", additionalProperties: false, properties: { summary: { type: "string" }, key_points: list, dates, notes: list, next_steps: list }, required: ["summary", "key_points", "dates", "notes", "next_steps"] };
    const r = await fetch("https://api.openai.com/v1/responses", { method: "POST",
      headers: { authorization: "Bearer " + aiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, instructions: ask, input: transcript,
        text: { format: { type: "json_schema", name: live ? "live" : "notes", strict: true, schema } } }),
      signal: AbortSignal.timeout(40000) });
    if (!r.ok) return json({});
    const d = await r.json();
    const out = (d.output ?? []).filter((o: any) => o.type === "message").flatMap((o: any) => o.content ?? [])
      .filter((c: any) => c.type === "output_text").map((c: any) => c.text).join("");
    try { return json(JSON.parse(out)); } catch { return json({}); }
  }
  if (body.action === "call_email") {
    const key = Deno.env.get("RESEND_API_KEY");
    const to = u.user.email;
    if (!key || !to) return json({ ok: false, error: "Email isn't set up." });
    const r = await fetch("https://api.resend.com/emails", { method: "POST",
      headers: { authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "Helux <ready@mail.dpahelpcenter.com>", to: [to],
        subject: String(body.subject || "Helux call notes").slice(0, 150), html: String(body.html || "").slice(0, 100000),
        attachments: body.pdf ? [{ filename: String(body.filename || "Helux call notes.pdf").slice(0, 80), content: String(body.pdf) }] : undefined }),
      signal: AbortSignal.timeout(20000) });
    return json({ ok: r.ok, to });
  }
  // Text composer helpers: Magic Compose (polish a draft) and Translate.
  if (body.action === "rewrite") {
    const key = Deno.env.get("OPENAI_API_KEY") || Deno.env.get("OPENAI_KEY");
    const text = String(body.text || "").slice(0, 2000);
    const mode = String(body.mode || "magic");
    if (!key || !text) return json({ text });
    const ask = mode.startsWith("translate:")
      ? `Translate this text message into ${mode.slice(10)}. Keep the tone. Reply with the translation only.`
      : "Rewrite this text message so it reads clear, warm and confident, same meaning, about the same length, natural texting style. Reply with the message only.";
    const r = await fetch("https://api.openai.com/v1/responses", { method: "POST",
      headers: { authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, instructions: ask, input: text }), signal: AbortSignal.timeout(20000) });
    if (!r.ok) return json({ text });
    const d = await r.json();
    const out = (d.output ?? []).filter((o: any) => o.type === "message").flatMap((o: any) => o.content ?? [])
      .filter((c: any) => c.type === "output_text").map((c: any) => c.text).join(" ").trim();
    return json({ text: out || text });
  }
  // "Helux, help me respond": 3 short reply drafts for a text conversation.
  if (body.action === "suggest") {
    const key = Deno.env.get("OPENAI_API_KEY") || Deno.env.get("OPENAI_KEY");
    const convo = String(body.conversation || "").slice(-4000);
    const avoid: string[] = Array.isArray(body.avoid) ? body.avoid.slice(0, 9).map(String) : [];
    if (!key || !convo) return json({ drafts: [] });
    const rules = [
      "You draft text-message replies for the phone's owner (\"Me\" in the conversation). Write exactly 3 different short replies they could send next, in their voice: natural, warm, confident, texting style, 1-2 sentences each.",
      "Give real variety (e.g. warm, brief, and one that asks a question).",
      "Never give legal, medical, financial, tax or mental-health advice, never make promises or commitments on the owner's behalf (money, dates, contracts), and never write anything harassing, deceptive, threatening or sexual. If the conversation needs professional advice, draft a reply that suggests talking to the right professional.",
      avoid.length ? "Do not repeat or closely paraphrase these earlier drafts: " + JSON.stringify(avoid) : "",
      "Reply with JSON only: {\"drafts\":[\"...\",\"...\",\"...\"]}",
    ].join(" ");
    const r = await fetch("https://api.openai.com/v1/responses", { method: "POST",
      headers: { authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, instructions: rules, input: convo,
        text: { format: { type: "json_schema", name: "drafts", strict: true, schema: { type: "object", additionalProperties: false,
          properties: { drafts: { type: "array", items: { type: "string" } } }, required: ["drafts"] } } } }),
      signal: AbortSignal.timeout(20000) });
    if (!r.ok) return json({ drafts: [] });
    const d = await r.json();
    const out = (d.output ?? []).filter((o: any) => o.type === "message").flatMap((o: any) => o.content ?? [])
      .filter((c: any) => c.type === "output_text").map((c: any) => c.text).join("");
    try { return json({ drafts: (JSON.parse(out).drafts ?? []).slice(0, 3) }); } catch { return json({ drafts: [] }); }
  }
  const question = String(body.question || "").slice(0, 600);
  const context: string[] = Array.isArray(body.context) ? body.context.slice(0, 50).map(String) : [];
  const history: { role: string; text: string }[] = Array.isArray(body.history) ? body.history.slice(-6) : [];
  if (!question) return json({ error: "No question" }, 400);

  const apiKey = Deno.env.get("OPENAI_API_KEY") || Deno.env.get("OPENAI_KEY");
  if (!apiKey) return json({ error: "No AI key" }, 500);
  const leads = await activeLeads();
  const byId = new Map(leads.map(l => [l.id, l]));
  let focus = context.filter(id => byId.has(id));
  let dial: { id: string; name: string; phone: string }[] = [];
  let read = "";

  const run = async (name: string, args: any) => {
    if (name === "count_leads") { const g = leads.filter(l => inGroup(l, args.group)); focus = g.map(l => l.id); return { group: GROUPS[args.group], count: g.length }; }
    if (name === "list_leads") { const g = leads.filter(l => inGroup(l, args.group)).slice(0, Math.min(25, args.limit || 10)); focus = g.map(l => l.id); return g.map(brief); }
    if (name === "find_lead") {
      const want = String(args.name).toLowerCase();
      const g = leads.filter(l => l.name.toLowerCase().includes(want) || want.includes(l.name.toLowerCase().split(" ")[0])).slice(0, 5);
      if (g.length) focus = g.map(l => l.id);
      return g.map(brief);
    }
    const ids: string[] = (args.lead_ids?.length ? args.lead_ids : focus).filter((id: string) => byId.has(id));
    if (name === "daisy_calls") {
      const calls = await callsFor(ids);
      return ids.map(id => {
        const mine = calls.filter((c: any) => c.lead_id === id);
        const last: any = mine[0];
        return { name: byId.get(id)!.name, calls_by_daisy: mine.length, last_call_at: last?.created_at ?? null,
          last_status: last?.result?.call_status ?? last?.status ?? null, last_outcome: last?.result?.outcome ?? null,
          last_summary: (last?.result?.summary ?? "").slice(0, 400) };
      });
    }
    if (name === "read_transcripts") {
      const calls = await callsFor(ids);
      const parts: string[] = [];
      for (const id of ids) {
        const last: any = calls.find((c: any) => c.lead_id === id && Array.isArray(c.result?.transcript) && c.result.transcript.length);
        const who = byId.get(id)!.name;
        if (!last) { parts.push(`There's no transcript for ${who}.`); continue; }
        const when = new Date(last.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });
        parts.push(`Daisy's call with ${who}, ${when}. ` + last.result.transcript.map((t: any) => `${t.role === "daisy" ? "Daisy" : who.split(" ")[0]}: ${t.text}`).join(" "));
      }
      read = parts.join(" ... ");
      return { queued: ids.length };
    }
    if (name === "start_dialing") {
      dial = ids.map(id => byId.get(id)!).filter(l => l.phone).map(l => ({ id: l.id, name: l.name, phone: l.phone! }));
      return { dialing: dial.map(d => d.name), missing_phone: ids.filter(id => !byId.get(id)!.phone).map(id => byId.get(id)!.name) };
    }
    return { error: "unknown tool" };
  };

  const input: any[] = [
    ...history.map(h => ({ role: h.role === "helux" ? "assistant" : "user", content: h.text })),
    { role: "user", content: `${question}\n\n[context lead ids: ${focus.join(",") || "none"}]` },
  ];
  let previous: string | undefined;
  let pending: any[] = input;
  let speech = "";
  for (let turn = 0; turn < 5; turn++) {
    const r = await fetch("https://api.openai.com/v1/responses", {
      method: "POST", headers: { authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, instructions: SYSTEM, tools, input: pending, ...(previous ? { previous_response_id: previous } : {}) }),
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) { console.warn("helux_crm_provider", r.status, (await r.text()).slice(0, 300)); return json({ speech: "I couldn't reach PREPHUB just now. Try me again." }, 200); }
    const data = await r.json();
    previous = data.id;
    const calls = (data.output ?? []).filter((o: any) => o.type === "function_call");
    if (!calls.length) {
      speech = (data.output ?? []).filter((o: any) => o.type === "message").flatMap((o: any) => o.content ?? [])
        .filter((c: any) => c.type === "output_text").map((c: any) => c.text).join(" ").trim();
      break;
    }
    pending = [];
    for (const c of calls) {
      let out: unknown;
      try { out = await run(c.name, JSON.parse(c.arguments || "{}")); } catch (e) { out = { error: String(e) }; }
      pending.push({ type: "function_call_output", call_id: c.call_id, output: JSON.stringify(out) });
    }
  }
  return json({ speech: speech || "Done.", context: focus, dial, read });
});
