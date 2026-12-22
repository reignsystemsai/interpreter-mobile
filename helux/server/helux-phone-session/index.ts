// helux-phone-session — no sign-on for Doug's own phones.
// Runs on the DPAHelpCenter project. The phone proves who it is with the private session it got when it was registered
// in Helux; if it is one of the two phones listed here, it gets the owner session Helux's brain, voice and Daisy need.
// Any other phone (registration is open) gets nothing: this session can read leads, text and order calls.
// To disconnect a lost phone: remove its id below, redeploy, and sign the owner account out of other sessions.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const OWNER = "d8bc7e10-8004-4d5e-b429-719242a57251";
const PHONES = new Map([
  ["1bc43a11-34d2-48d9-a1bf-5c9126db42ed", "iPhone"],
  ["e218345e-f634-4e30-8462-e0d2d5a7f831", "Android"],
]);
// Helux's phone backend (public address and publishable key, the same ones inside the app).
const PHONE_URL = "https://dgiwbhgxjqisroilttok.supabase.co";
const PHONE_KEY = "sb_publishable_MGU7JDQk3UV3rtjQ9x_Oag_yAS4QJex";

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return reply({ error: "Phone not recognized." }, 401);

  // The phone backend itself confirms the token; nothing the phone says about itself is trusted.
  const { data: { user } } = await createClient(PHONE_URL, PHONE_KEY, options).auth.getUser(token);
  if (!user) return reply({ error: "Phone not recognized." }, 401);
  const phone = PHONES.get(user.id);
  if (!phone) return reply({ error: "This phone isn't connected to Helux's brain." }, 403);

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, options);
  const { data: member } = await admin.from("manager_members").select("role,active").eq("user_id", OWNER).maybeSingle();
  if (!member?.active || member.role !== "owner") return reply({ error: "Owner account is not active." }, 403);
  const { data: account } = await admin.auth.admin.getUserById(OWNER);
  if (!account.user?.email) return reply({ error: "Owner account is unavailable." }, 503);

  // Makes a one-time code and uses it right here. No email is sent.
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email: account.user.email });
  const code = link.data?.properties?.hashed_token;
  if (!code) return reply({ error: "Could not connect right now." }, 503);
  const { data: { session } } = await createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, options)
    .auth.verifyOtp({ type: "magiclink", token_hash: code });
  if (!session || session.user.id !== OWNER) return reply({ error: "Could not connect right now." }, 503);

  console.info(JSON.stringify({ event: "helux_phone_connected", phone }));
  return reply({ access_token: session.access_token, refresh_token: session.refresh_token });
});
