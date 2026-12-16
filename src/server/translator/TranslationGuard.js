const FILLERS = new Set([
  "oh", "ah", "uh", "um", "er", "hmm", "hm", "mm", "mmm", "eh", "ay", "em", "ajá", "ajam",
  "very", "bang", "ahem", "uh huh"
]);

function normalizeSpeech(text) {
  return text.normalize("NFKC").toLowerCase()
    .replace(/[’']/g, "").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();
}

function isFiller(text) {
  const normalized = normalizeSpeech(text);
  return !normalized || FILLERS.has(normalized);
}

function matchesSpeech(left, right) {
  if (!left || !right) return false;
  if (left === right) return true;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  return short.split(" ").length >= 3 && short.length >= long.length * 0.65 &&
    (" " + long + " ").includes(" " + short + " ");
}

class PlaybackHistory {
  constructor() {
    this.byRole = { caller: [], recipient: [] };
  }

  start(role, text, now = Date.now()) {
    const item = { text: normalizeSpeech(text), start: now, end: now };
    this.byRole[role] = [...this.byRole[role].slice(-11), item];
    return item;
  }

  matches(role, text, startedAt) {
    const normalized = normalizeSpeech(text);
    return this.byRole[role].some(({ text: played, start, end }) =>
      startedAt >= start - 100 && startedAt <= end + 1100 && matchesSpeech(normalized, played));
  }
}

function validatedTranslation(raw, original, sourceLanguage) {
  let translation;
  try {
    ({ translation } = JSON.parse(raw));
  } catch {
    return null;
  }
  if (typeof translation !== "string" || !translation.trim() || translation.length > 4096) return null;
  const spoken = normalizeSpeech(original);
  const output = normalizeSpeech(translation);
  if (!output || /\b(?:ill translate for you|i will translate for you|voy a traducir todo|please go ahead and speak)\b/.test(output)) return null;
  if (output === spoken && spoken.split(" ").length >= 3 && /\p{Ll}/u.test(original) &&
      !original.trim().split(/\s+/).every((word) => /^\p{Lu}/u.test(word))) return null;
  if (sourceLanguage !== "en" && sourceLanguage !== "es") return translation.trim();
  if (/^(?:one moment|un momento|um momento)$/.test(output) &&
      !/^(?:one moment|just a moment|un momento|solo un momento|um momento)$/.test(spoken)) return null;
  if (/^(?:(?:ok|okay|sure|entendido|claro) )?(?:hello|hi|hola|oi|bonjour)$/.test(output) &&
      !/^(?:(?:ok|okay|sure|entendido|claro) )?(?:hello|hi|hola|oi|ola|bonjour|salut|ciao|hallo|olá|привет|こんにちは|你好|안녕하세요)$/.test(spoken)) return null;
  if (/^(?:ok|okay|understood|entendido|entendi|comprendido)$/.test(output) &&
      !/^(?:ok|okay|understood|entendido|entendi|comprendido|i understand|i got it|got it|lo entiendo|entiendo|eu entendo)$/.test(spoken)) return null;
  return translation.trim();
}

module.exports = { PlaybackHistory, isFiller, validatedTranslation };
