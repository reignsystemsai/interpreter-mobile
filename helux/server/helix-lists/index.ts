// helix-lists — the lists of calls and texts Doug approves together, sent by the server at the time he set.
// Runs on the DPAHelpCenter project. The phone saves a list only after his yes; a clock (pg_cron) wakes this up when one is due.
// Calls go through Daisy (manager-daisy), exactly as if he had said them one at a time, so do-not-call and every other
// rule still applies. Texts go from the DPA number. The phone also sends single texts through here. Calls go one after another. Nothing is ever sent twice or retried by itself.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { outcome, TOO_LATE } from "./outcome.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const URL_ = Deno.env.get("SUPABASE_URL")!, LINE = "+16892681400";
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, options);
const reply = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const must = (r: any): any => { if (r.error) throw new Error(r.error.message); return r.data; };
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const now = () => new Date().toISOString();

async function isOwner(id: string) {
  const { data } = await admin.from("manager_members").select("role,active").eq("user_id", id).maybeSingle();
  return !!data?.active && data.role === "owner";
}
/** Doug's own sign-in for this run only (same way his phone gets it). No email is sent. */
async function signIn(owner: string): Promise<{ token: string; out: () => Promise<unknown> }> {
  if (!await isOwner(owner)) throw new Error("The owner account is not active.");
  const { data: account } = await admin.auth.admin.getUserById(owner);
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email: account.user?.email ?? "" });
  const code = link.data?.properties?.hashed_token;
  if (!code) throw new Error("Could not sign in to send.");
  const client = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, options);
  const { data: { session } } = await client.auth.verifyOtp({ type: "magiclink", token_hash: code });
  if (!session || session.user.id !== owner) throw new Error("Could not sign in to send.");
  return { token: session.access_token, out: () => client.auth.signOut({ scope: "local" }).catch(() => undefined) };
}
const post = async (fn: string, token: string, body: unknown, ms: number) => {
  const r = await fetch(`${URL_}/functions/v1/${fn}`, { method: "POST", signal: AbortSignal.timeout(ms),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { ok: r.ok, data: await r.json().catch(() => ({})) as any };
};
const settle = (id: string, status: string, result: string) => admin.from("helix_list_items").update({ status, result: result.slice(0, 700), finished_at: now() }).eq("id", id).in("status", ["claimed", "calling"]);

/** One text from the DPA number, the way every other DPA text goes out. Throws only when it can't tell whether it went. */
async function textOut(to: string, message: string): Promise<{ ok: boolean; result: string }> {
  if (!/^\+1[2-9]\d{9}$/.test(to)) return { ok: false, result: "The text didn't go out. That isn't a US number." };
  const config = must(await admin.rpc("prephub_sms_config")) ?? {};
  const account = config.account?.trim() || Deno.env.get("TWILIO_ACCOUNT_SID")?.trim(), service = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim() || config.service?.trim(), pass = Deno.env.get("TWILIO_AUTH_TOKEN")?.trim();
  if (!account || !service || !pass) return { ok: false, result: "The text didn't go out. Texting isn't set up on the server." };
  const state = must(await admin.rpc("daisy_phone_contact_state", { p_phone: to })) ?? {};
  if (state.blocked || state.inactive) return { ok: false, result: "Not sent. This number is marked do not contact, paused or inactive." };
  const base = `https://api.twilio.com/2010-04-01/Accounts/${account}/Messages`, headers = { Authorization: "Basic " + btoa(account + ":" + pass) };
  const r = await fetch(base + ".json", { method: "POST", signal: AbortSignal.timeout(20000), headers, body: new URLSearchParams({ To: to, From: LINE, MessagingServiceSid: service, Body: message }) });
  const sent = await r.json().catch(() => ({})) as any;
  if (!r.ok) return { ok: false, result: sent.code === 21610 ? "Not sent. They replied STOP to texts from this number." : "The text didn't go out. " + String(sent.message ?? "") };
  if (!sent.sid) throw new Error("no answer");
  // Accepted isn't delivered: a few seconds is enough to catch a phone company turning it away.
  for (let i = 0; i < 4; i++) {
    await wait(1500);
    const now = await fetch(`${base}/${sent.sid}.json`, { headers, signal: AbortSignal.timeout(8000) }).then(x => x.json()).catch(() => null) as any;
    if (now?.status === "delivered") return { ok: true, result: "Text delivered." };
    if (now?.status === "undelivered" || now?.status === "failed") return { ok: false, result: `The phone company didn't deliver it${now.error_code ? ` (code ${now.error_code})` : ""}.` };
  }
  return { ok: true, result: "Text sent." };
}
async function sendText(item: any) {
  try { const t = await textOut(item.phone, item.message); await settle(item.id, t.ok ? "done" : "failed", t.result); }
  catch { await settle(item.id, "unsure", "I couldn't confirm this text went out. Check before sending it again."); }
}
async function placeCall(item: any, token: string) {
  try {
    const r = await post("manager-daisy", token, { action: "report", request_id: item.id, conversation_id: crypto.randomUUID(),
      question: `Call ${item.name} at ${item.phone} and tell them: ${item.message}` }, 90000);
    const call = (r.data?.action_drafts ?? []).find((d: any) => d.kind === "call");
    if (call && ["submitted", "executing", "completed"].includes(call.status)) { must(await admin.from("helix_list_items").update({ status: "calling", action_id: call.id }).eq("id", item.id).eq("status", "claimed")); return; }
    await settle(item.id, "failed", "The call wasn't placed. " + (r.data?.answer ?? r.data?.error ?? ""));
  } catch { /* It may still have been placed: follow() looks it up by its id instead of calling again. */ }
}
/** Where the call under way stands, from Daisy's own record. */
async function follow() {
  for (const item of must(await admin.from("helix_list_items").select("*").in("status", ["claimed", "calling"])) ?? []) {
    const age = Date.now() - Date.parse(item.started_at);
    if (item.kind === "text") { if (age > 180000) await settle(item.id, "unsure", "I couldn't confirm this text went out. Check before sending it again."); continue; }
    const { data: action } = await admin.from("daisy_crm_actions").select("id,status,result,updated_at").eq("id", item.action_id ?? item.id).maybeSingle();
    if (!action) { if (age > 240000) await settle(item.id, "failed", "The call wasn't placed."); continue; }
    if (item.status === "claimed" && age < 120000) continue; // the request that placed it is still finishing
    if (item.status === "claimed") await admin.from("helix_list_items").update({ status: "calling", action_id: action.id }).eq("id", item.id).eq("status", "claimed");
    const end = outcome(action, age);
    if (end) await settle(item.id, end.status, end.result);
  }
}
/** One wake-up: starts what's due and works through it for under a minute; the next wake-up carries on. */
async function run() {
  const until = Date.now() + 50000;
  must(await admin.from("helix_lists").update({ status: "running" }).eq("status", "scheduled").lte("run_at", now()));
  let me: Awaited<ReturnType<typeof signIn>> | undefined, whose = "";
  try {
    do {
      await follow();
      const lists = must(await admin.from("helix_lists").select("id,owner_id,run_at").eq("status", "running").order("run_at")) ?? [];
      if (!lists.length) break;
      for (const list of lists) {
        // If the server was down at 8, a "good morning" must not go out at midnight.
        if (Date.now() - Date.parse(list.run_at) > TOO_LATE) {
          const { data: begun } = await admin.from("helix_list_items").select("id").eq("list_id", list.id).not("started_at", "is", null).limit(1);
          if (!begun?.length) await admin.from("helix_list_items").update({ status: "failed", result: "Not sent. Its time passed before I could send it.", finished_at: now() }).eq("list_id", list.id).eq("status", "waiting");
        }
        for (const kind of ["text", "call"] as const) for (;;) {
          const [item] = must(await admin.rpc("helix_list_claim", { p_list: list.id, p_kind: kind })) as any[] ?? [];
          if (!item) break;
          if (kind === "text") { await sendText(item); continue; }
          try {
            if (whose !== list.owner_id) { await me?.out(); me = await signIn(list.owner_id); whose = list.owner_id; }
          } catch (problem) { await settle(item.id, "failed", "Not sent. " + (problem instanceof Error ? problem.message : "")); continue; }
          await placeCall(item, me!.token);
          break;
        }
        const { data: open } = await admin.from("helix_list_items").select("id").eq("list_id", list.id).in("status", ["waiting", "claimed", "calling"]).limit(1);
        if (open && !open.length) await admin.from("helix_lists").update({ status: "done", finished_at: now() }).eq("id", list.id).eq("status", "running");
      }
      await wait(4000);
    } while (Date.now() < until);
  } catch (problem) { console.warn(JSON.stringify({ event: "helix_lists_failed", message: String(problem).slice(0, 200) })); }
  finally { await me?.out(); }
}

Deno.serve(async req => {
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  const body: any = await req.json().catch(() => ({}));
  try {
    if (body.action === "tick") {
      const { data: ok } = await admin.rpc("helix_lists_key_ok", { k: req.headers.get("x-helix-lists-key") ?? "" });
      if (ok !== true) return reply({ error: "not allowed" }, 401);
      EdgeRuntime.waitUntil(run()); return reply({ ok: true }, 202);
    }
    const { data: { user } } = await admin.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
    if (!user) return reply({ error: "sign in" }, 401);
    if (!await isOwner(user.id)) return reply({ error: "owner only" }, 403);
    const mine = () => admin.from("helix_lists").select("id,label,run_at,tz,status,items:helix_list_items(id,pos,kind,name,phone,message,status,result)").eq("owner_id", user.id);
    if (body.action === "text") {
      const message = typeof body.message === "string" ? body.message.trim().slice(0, 900) : "";
      if (!message) return reply({ error: "There's no message to send." }, 400);
      const t = await textOut(String(body.to ?? ""), message);
      return reply(t.ok ? { ok: true, result: t.result } : { error: t.result }, t.ok ? 200 : 400);
    }
    if (body.action === "create") {
      const id = must(await admin.rpc("helix_list_create", { p_owner: user.id, p: body.list }));
      if (!body.list?.run_at) EdgeRuntime.waitUntil(run()); // "do it now" doesn't wait for the clock
      return reply({ ok: true, list: must(await mine().eq("id", id).single()) });
    }
    if (body.action === "current") {
      const open = must(await mine().in("status", ["running", "scheduled"]).order("run_at").limit(10)) ?? [];
      const fresh = must(await mine().eq("status", "done").is("seen_at", null).gte("finished_at", new Date(Date.now() - 36 * 3600000).toISOString()).order("finished_at", { ascending: false }).limit(1)) ?? [];
      return reply({ ok: true, lists: [...open.filter((l: any) => l.status === "running"), ...fresh, ...open.filter((l: any) => l.status === "scheduled")] });
    }
    if (!uuid(body.list_id)) return reply({ error: "Which list?" }, 400);
    const list = must(await mine().eq("id", body.list_id).maybeSingle());
    if (!list) return reply({ error: "I can't find that list." }, 404);
    if (body.action === "seen") must(await admin.from("helix_lists").update({ seen_at: now() }).eq("id", list.id).eq("status", "done"));
    else if (body.action === "remove" || body.action === "cancel") {
      const all = body.action === "cancel", ids = Array.isArray(body.item_ids) ? body.item_ids.filter(uuid) : [];
      let q = admin.from("helix_list_items").update({ status: "removed" }).eq("list_id", list.id).eq("status", "waiting");
      if (!all) q = q.in("id", ids);
      const gone = must(await q.select("id")) ?? [];
      const { data: left } = await admin.from("helix_list_items").select("id").eq("list_id", list.id).neq("status", "removed").limit(1);
      if (left && !left.length) await admin.from("helix_lists").update({ status: "cancelled", finished_at: now() }).eq("id", list.id).in("status", ["scheduled", "running"]);
      return reply({ ok: true, removed: gone.length, list: must(await mine().eq("id", list.id).single()) });
    } else return reply({ error: "Unknown action" }, 400);
    return reply({ ok: true });
  } catch (problem) { return reply({ error: problem instanceof Error ? problem.message : "Something went wrong." }, 400); }
});
