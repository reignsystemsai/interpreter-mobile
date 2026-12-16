const { createClient } = require("@supabase/supabase-js");

let adminClient;

function serviceKeyFetch(projectUrl, secretKey) {
  const origin = new URL(projectUrl).origin;
  const serviceKeyPaths = new Set([
    "/rest/v1/rpc/issue_translator_livekit_token",
    "/rest/v1/rpc/phone_reserve_test_installation",
    "/rest/v1/rpc/start_translator_capture_call",
    "/rest/v1/rpc/finish_translator_capture_call",
    "/rest/v1/call_transcripts",
    "/rest/v1/call_recordings",
    "/rest/v1/rpc/expired_translator_recordings"
  ]);

  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const recordingStorage = url.pathname === "/storage/v1/object/call-recordings" ||
      url.pathname.startsWith("/storage/v1/object/call-recordings/");
    if (url.origin !== origin || (!serviceKeyPaths.has(url.pathname) && !recordingStorage)) return fetch(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    // The Data API authenticates modern secret keys through apikey, not a JWT.
    if (headers.get("authorization") === `Bearer ${secretKey}`) headers.delete("authorization");
    return fetch(input, { ...init, headers });
  };
}

function isSupabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
}

function getSupabaseAdmin() {
  if (!isSupabaseConfigured()) return null;
  if (!adminClient) {
    const projectUrl = process.env.SUPABASE_URL;
    const secretKey = process.env.SUPABASE_SECRET_KEY.trim();
    adminClient = createClient(
      projectUrl,
      secretKey,
      {
        auth: { autoRefreshToken: false, persistSession: false },
        ...(secretKey.startsWith("sb_secret_") ? { global: { fetch: serviceKeyFetch(projectUrl, secretKey) } } : {})
      }
    );
  }
  return adminClient;
}

async function authenticateUser(req, res, next, allowPhoneInstallation) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return res.status(503).json({ error: "Account services are not configured" });
  }

  const authorization = req.get("authorization") || "";
  const token = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length).trim()
    : "";
  if (!token) return res.status(401).json({ error: "Authentication required" });

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return res.status(401).json({ error: "Invalid or expired session" });
  }

  const phoneInstallation = data.user.app_metadata?.phone_install_app;
  if (allowPhoneInstallation ? phoneInstallation !== req.phoneAppId : Boolean(phoneInstallation)) {
    return res.status(403).json({ error: "Account access denied" });
  }
  req.interpreterUser = data.user;
  return next();
}

function requireUser(req, res, next) {
  return authenticateUser(req, res, next, false);
}

function requirePhoneUser(req, res, next) {
  return authenticateUser(req, res, next, true);
}

module.exports = { getSupabaseAdmin, isSupabaseConfigured, requirePhoneUser, requireUser };
