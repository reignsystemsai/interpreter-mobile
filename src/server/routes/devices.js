const express = require("express");
const { normalizeE164 } = require("../devices");
const { getSupabaseAdmin, isSupabaseConfigured } = require("../supabase");

const router = express.Router();
const pendingPhoneNumbers = new Set();

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function logPersistenceError(operation, { error, status }) {
  const databaseCode = /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(error.code) ? error.code : null;
  const code = databaseCode ?? (status ? `HTTP_${status}` : "SUPABASE_REQUEST_FAILED");
  console.error(`[VoiceCall] ${operation} persistence failed`, { code, status });
}

function phoneAlreadyRegistered(res) {
  return res.status(409).json({
    code: "phone_already_registered",
    error: "This phone number is already registered to another device. Enter a different number."
  });
}

router.post("/register", async (req, res) => {
  if (!isSupabaseConfigured()) return res.status(503).json({ error: "Device registration is temporarily unavailable." });
  const deviceId = cleanText(req.body?.deviceId, 120);
  const phoneNumberE164 = normalizeE164(req.body?.phoneNumber, req.body?.defaultRegion);
  const platform = req.body?.platform === "ios" ? "ios" : req.body?.platform === "android" ? "android" : "";
  const pushToken = cleanText(req.body?.pushToken, 300) || null;
  const appVersion = cleanText(req.body?.appVersion, 40) || null;
  if (deviceId.length < 16 || !phoneNumberE164 || !platform) {
    return res.status(400).json({ error: "Invalid device registration." });
  }

  const now = new Date().toISOString();
  const registration = {
    device_id: deviceId,
    enabled: true,
    last_seen_at: now,
    phone_number_e164: phoneNumberE164,
    platform,
    updated_at: now
  };
  if (pushToken) registration.push_token = pushToken;
  if (pendingPhoneNumbers.has(phoneNumberE164)) {
    return res.status(409).json({
      code: "registration_in_progress",
      error: "A registration is in progress for this number. Try again in a moment."
    });
  }
  pendingPhoneNumbers.add(phoneNumberE164);
  try {
    return await persistRegistration(registration, appVersion, res);
  } finally {
    pendingPhoneNumbers.delete(phoneNumberE164);
  }
});

async function persistRegistration(registration, appVersion, res) {
  const { device_id: deviceId, phone_number_e164: phoneNumberE164, platform } = registration;
  const admin = getSupabaseAdmin();
  const owner = await admin.from("device_installations").select("id")
    .eq("phone_number_e164", phoneNumberE164).neq("device_id", deviceId).limit(1).maybeSingle();
  if (owner.error) {
    logPersistenceError("registration ownership lookup", owner);
    return res.status(500).json({ error: "Unable to verify the phone number.", code: "registration_persistence_failed" });
  }
  if (owner.data) return phoneAlreadyRegistered(res);

  const upsertInstallation = (values) => admin.from("device_installations")
    .upsert(values, { onConflict: "device_id" })
    .select("id,device_id,phone_number_e164,platform,enabled")
    .single();
  let result = await upsertInstallation({ ...registration, app_version: appVersion });
  // The original device routing migration does not include app_version.
  // The Data API rejects this write before inserting anything when that column is absent.
  if (result.error?.code === "PGRST204" && result.error.message?.includes("'app_version'")) {
    result = await upsertInstallation(registration);
  }
  const { data, error, status } = result;
  if (error?.code === "P0004" && error.message === "phone_already_registered") return phoneAlreadyRegistered(res);
  if (error) {
    logPersistenceError("device registration", { error, status });
    return res.status(500).json({ error: "Unable to register this device.", code: "registration_persistence_failed" });
  }
  if (!data || data.device_id !== deviceId || data.phone_number_e164 !== phoneNumberE164) {
    return res.status(500).json({ error: "Unable to verify device registration.", code: "registration_verification_failed" });
  }
  console.info("[DeviceRouting] device registered", { deviceId: data.device_id, platform });
  return res.status(200).json({
    installationId: data.id,
    deviceId: data.device_id,
    phoneNumberE164: data.phone_number_e164,
    platform: data.platform,
    enabled: data.enabled
  });
}

router.post("/lookup", async (req, res) => {
  if (!isSupabaseConfigured()) return res.status(503).json({ error: "Device lookup is temporarily unavailable." });
  const phoneNumberE164 = normalizeE164(req.body?.phoneNumber, req.body?.defaultRegion);
  if (!phoneNumberE164) return res.status(400).json({ error: "Invalid phone number." });
  const deviceId = cleanText(req.body?.deviceId, 120);
  if (req.body?.deviceId != null && deviceId.length < 16) {
    return res.status(400).json({ error: "Invalid device ID." });
  }
  const lookup = getSupabaseAdmin()
    .from("device_installations")
    .select("id,device_id,platform")
    .eq("phone_number_e164", phoneNumberE164)
    .eq("enabled", true);
  if (deviceId) lookup.eq("device_id", deviceId);
  const { data, error, status } = await lookup
    .order("last_seen_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logPersistenceError("device lookup", { error, status });
    return res.status(500).json({ error: "Unable to look up this device." });
  }
  if (!data) return res.status(200).json({ found: false });
  return res.status(200).json({ found: true, installationId: data.id, deviceId: data.device_id, platform: data.platform });
});

module.exports = router;
