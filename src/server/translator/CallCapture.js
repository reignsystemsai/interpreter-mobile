const { setTimeout: delay } = require("node:timers/promises");

async function writeWithRetry(write) {
  for (const pause of [0, 200, 1000]) {
    if (pause) await delay(pause);
    const { error } = await write();
    if (!error) return;
    if (pause === 1000) throw new Error(error.code || "database request failed");
  }
}

module.exports = { writeWithRetry };
