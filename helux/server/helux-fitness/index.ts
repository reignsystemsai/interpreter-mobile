// helux-fitness — carries the training screen's entries and photos between Helux and Lifestyle 6. Owner only.
// Same two checks as helux-voice: his sign-in, then the pass his 4-digit code earned. It keeps nothing and logs no entries or photos.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type", "Cache-Control": "no-store" };
const reply = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { ...cors, "Content-Type": "application/json" } });
const enc = new TextEncoder();
const hmac = async (secret: string, text: string) => {
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(text)));
};
const plain = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const OPS = new Set(["ping", "load", "save", "photo", "add-photo"]);
let linkKey = "";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return reply({});
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, admin = createClient(Deno.env.get("SUPABASE_URL")!, secret);
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return reply({ error: "sign in" }, 401);
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return reply({ error: "sign in" }, 401);
  const { data: owner } = await admin.from("manager_members").select("role,active").eq("user_id", user.id).maybeSingle();
  if (!owner?.active || owner.role !== "owner") return reply({ error: "owner only" }, 403);
  const text = await req.text();
  if (text.length > 2600000) return reply({ error: "too large" }, 413);
  let body: any; try { body = JSON.parse(text); } catch { return reply({ error: "bad request" }, 400); }
  if (!OPS.has(body?.op)) return reply({ error: "bad request" }, 400);

  // The code is needed unless it is switched off on the server. Anything unclear counts as locked.
  const sign = async (until: string) => plain(await hmac(secret, "helux-life:" + until));
  const [until, sig] = String(body.life_pass ?? "").slice(0, 200).split(".");
  const good = Boolean(sig) && Number(until) > Date.now() && same(sig, await sign(until));
  if (!good) { const { data, error } = await admin.from("helux_settings").select("value").eq("key", "life_code_lock").maybeSingle(); if (error || data?.value === "on") return reply({ error: "locked", locked: true }, 423); }
  const next = String(Date.now() + 10 * 60000), pass = good ? next + "." + await sign(next) : undefined;
  if (body.op === "ping") return reply({ ok: true, pass });

  try {
    if (!linkKey) { const { data } = await admin.rpc("prephub_contacts_broker_key"); if (typeof data !== "string" || !data) throw new Error("no key"); linkKey = data; }
    const ask = JSON.stringify({ op: body.op, records: body.records, id: body.id, jpeg: body.jpeg }), stamp = String(Date.now());
    const mark = plain(await hmac(linkKey, `helux-fitness:${stamp}:${ask}`)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    const r = await fetch("https://lifestylesix.com/api/internal/helux-fitness", { method: "POST", redirect: "error", signal: AbortSignal.timeout(20000), headers: { "Content-Type": "application/json", "x-helux-signature": `${stamp}.${mark}` }, body: ask });
    if (r.status === 401) linkKey = "";
    const said = await r.json().catch(() => ({ error: "no answer" }));
    if (!r.ok) console.warn(JSON.stringify({ event: "helux_fitness_refused", op: body.op, status: r.status }));
    return reply({ ...said, pass }, r.ok ? 200 : r.status === 401 ? 502 : r.status);
  } catch (e) { console.warn(JSON.stringify({ event: "helux_fitness_failed", op: body.op, message: String(e).slice(0, 120) })); return reply({ error: "no answer", pass }, 502); }
});
