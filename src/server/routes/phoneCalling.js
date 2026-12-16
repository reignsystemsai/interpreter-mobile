const express = require("express");
const { createClient } = require("@supabase/supabase-js");

const { getSupabaseAdmin, requirePhoneUser } = require("../supabase");
const { validExpoPushToken } = require("../push");

const router = express.Router();
const APPS = new Set(["helux"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

router.use((req, res, next) => {
  const appId = req.get("X-Phone-App-Id");
  if (!APPS.has(appId) || req.query.appId !== appId ||
      (req.body?.appId !== undefined && req.body.appId !== appId)) {
    return res.status(400).json({ error: "Invalid phone app." });
  }
  req.phoneAppId = appId;
  return next();
});

router.post("/pilot-sessions", async (req, res) => {
  const { installationId, password, email, phone } = req.body ?? {};
  if (typeof installationId !== "string" || !UUID.test(installationId) ||
      typeof password !== "string" || !/^[a-f0-9]{64}$/.test(password) ||
      typeof email !== "string" || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email) ||
      typeof phone !== "string" || !/^\+[1-9][0-9]{6,14}$/.test(phone)) {
    return res.status(400).json({ error: "Invalid registration details." });
  }

  const admin = getSupabaseAdmin();
  if (!admin) return res.status(503).json({ error: "Registration is unavailable." });

  const reservationArgs = {
    p_app_id: req.phoneAppId,
    p_phone: phone,
    p_email: email,
    p_installation_id: installationId,
  };
  let reservation = await admin.rpc("phone_reserve_test_installation", reservationArgs);
  if (reservation.error?.code === "PGRST303") {
    reservation = await admin.rpc("phone_reserve_test_installation", reservationArgs);
  }
  if (reservation.error) {
    console.warn("[Phone] Pilot enrollment check failed", { appId: req.phoneAppId, code: reservation.error.code });
    return res.status(503).json({ error: "Registration is unavailable." });
  }
  if (reservation.data !== true) return res.status(403).json({ error: "Registration is unavailable." });

  // This internal address is never used to send mail. The tester's real
  // email is used only to bind the registration to the installation.
  const installEmail = `${req.phoneAppId}.${installationId.toLowerCase()}@example.com`;
  const authClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY.trim(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const signIn = () => authClient.auth.signInWithPassword({ email: installEmail, password });
  let result = await signIn();
  if (result.error?.code === "invalid_credentials") {
    const { error } = await admin.auth.admin.createUser({
      email: installEmail,
      password,
      email_confirm: true,
      app_metadata: { phone_install_app: req.phoneAppId },
    });
    if (error && !["email_exists", "user_already_exists"].includes(error.code)) {
      console.warn("[Phone] Pilot account setup failed", { appId: req.phoneAppId, code: error.code });
      return res.status(503).json({ error: "Registration is unavailable." });
    }
    result = await signIn();
  }

  const { session, user } = result.data ?? {};
  if (result.error || !session || user?.app_metadata?.phone_install_app !== req.phoneAppId) {
    if (result.error) {
      console.warn("[Phone] Pilot sign-in failed", { appId: req.phoneAppId, code: result.error.code, status: result.error.status });
    }
    return res.status(403).json({ error: "Registration is unavailable." });
  }

  res.set("Cache-Control", "no-store");
  return res.json({ accessToken: session.access_token, refreshToken: session.refresh_token });
});

router.put("/push-devices", requirePhoneUser, async (req, res) => {
  const { deviceId, platform, provider, token } = req.body ?? {};
  if (typeof deviceId !== "string" || !UUID.test(deviceId) ||
      !["android", "ios"].includes(platform) || typeof token !== "string" ||
      !(provider === "expo" && validExpoPushToken(token) ||
        provider === "fcm" && platform === "android" && /^[A-Za-z0-9_:-]{20,4096}$/.test(token))) {
    return res.status(400).json({ error: "Invalid call notification registration." });
  }

  // Use the authenticated user's token so the RPC authorizes device ownership.
  const userClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY.trim(), {
    accessToken: async () => req.get("authorization").slice("Bearer ".length).trim(),
  });
  const { error } = await userClient.rpc("phone_register_push_device", {
    p_app_id: req.phoneAppId,
    p_device_id: deviceId,
    p_platform: platform,
    p_provider: provider,
    p_token: token,
  });

  if (error?.code === "42501") return res.status(403).json({ error: "Device access denied." });
  if (error) {
    console.warn("[Phone] Push registration failed", { appId: req.phoneAppId, code: error.code });
    return res.status(503).json({ error: "Call notifications are unavailable." });
  }
  return res.status(204).end();
});

module.exports = router;
