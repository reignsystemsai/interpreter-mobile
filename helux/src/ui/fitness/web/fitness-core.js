// Fitness & Training: the plan and its rules. No screen code here, so every rule can be tested on its own.
(() => {
  "use strict";
  const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const WEEKS = [1, 2, 3, 4, 5, 6];
  const ex = (key, name, sets, lo, hi, more = {}) => ({ key, move: more.move || key, name, sets, lo, hi, ...more });
  const PLAN = {
    mon: { title: "Lower A", focus: "Glutes and hamstrings", kind: "lower", moves: [
      ex("hip-thrust", "Hip thrust", 3, 8, 12, { big: 1, swaps: ["Floor bridge with a pause", "Backpack-loaded bridge"], cue: "Pause at the top. Ribs down, chin tucked." }),
      ex("db-rdl", "Dumbbell Romanian deadlift", 3, 8, 10, { big: 1, swaps: ["Backpack Romanian deadlift", "Unloaded hip hinge"], cue: "Push the hips back. Stop where the hamstrings stop you." }),
      ex("leg-curl", "Seated or lying leg curl", 2, 10, 15, { iso: 1, swaps: ["Towel or slider leg curl", "Band leg curl"], cue: "Slow on the way back." }),
      ex("hip-abduction", "Seated hip abduction", 2, 15, 20, { iso: 1, swaps: ["Side-lying hip abduction", "Band abduction"], cue: "Hold the open position for a beat." }),
      ex("reverse-crunch", "Reverse crunch", 2, 8, 12, { iso: 1, body: 1, swaps: ["Dead bug"], cue: "Slow pelvic curl. Full exhale at the top." }),
      ex("leg-extension", "Leg extension", 2, 12, 15, { iso: 1, swaps: ["Seated knee straightens with a pause", "Wall sit in a comfortable range"], cue: "Pain-free range. Pause at the top." }),
      ex("calf-raise-a", "Seated calf raise", 2, 12, 15, { move: "calf-raise", iso: 1, swaps: ["Supported calf raise, both feet", "Band ankle press"], cue: "Full stretch, pause at the top." }) ] },
    tue: { title: "Upper A", focus: "Back and shoulders, jog", kind: "upper", moves: [
      ex("pulldown", "Pull-up or neutral-grip pulldown", 3, 6, 10, { big: 1, swaps: ["Anchored band pulldown"], cue: "Drive the elbows to the back pockets." }),
      ex("incline-press", "Incline dumbbell press", 3, 8, 12, { big: 1, swaps: ["Incline push-up", "Floor push-up"], cue: "Shoulder blades set. Control the lowering." }),
      ex("row", "Chest-supported row", 2, 8, 12, { swaps: ["Anchored band row"], cue: "Chest stays on the pad." }),
      ex("lateral-raise-cable", "Cable lateral raise", 3, 12, 20, { move: "lateral-raise", iso: 1, swaps: ["Light band raise", "Water-bottle raise"], cue: "Lead with the elbow. Stop at shoulder height." }),
      ex("rear-delt-fly", "Rear-delt fly", 2, 12, 20, { iso: 1, swaps: ["Band pull-apart"], cue: "Wide arc, no shrug." }) ] },
    wed: { title: "Incline day", focus: "Incline treadmill and posing", kind: "easy", posing: "10 min: front, side and back, relaxed breathing", moves: [] },
    thu: { title: "Lower B", focus: "Glutes and quads", kind: "lower", moves: [
      ex("leg-press", "Leg press", 3, 8, 12, { big: 1, swaps: ["Supported sit-to-stand", "Glute bridge (quad movement skipped)"], cue: "Comfortable range only." }),
      ex("glute-bridge", "Dumbbell or machine glute bridge", 2, 10, 15, { swaps: ["Floor bridge with a pause", "Backpack-loaded bridge"], cue: "Squeeze for a full second." }),
      ex("kickback", "Cable kickback", 2, 12, 15, { iso: 1, side: 1, swaps: ["Quadruped hip extension"], cue: "Move from the hip, not the low back." }),
      ex("leg-curl", "Seated or lying leg curl", 2, 10, 15, { iso: 1, swaps: ["Towel or slider leg curl", "Band leg curl"], cue: "Slow on the way back." }),
      ex("cable-crunch", "Cable crunch", 2, 10, 15, { iso: 1, swaps: ["Band crunch", "Dead bug"], cue: "Ribs to pelvis. Exhale fully." }),
      ex("calf-raise-b", "Seated calf raise", 2, 12, 15, { move: "calf-raise", iso: 1, swaps: ["Supported calf raise, both feet", "Band ankle press"], cue: "Full stretch, pause at the top." }) ] },
    fri: { title: "Upper B", focus: "Shoulders and lats, stairs", kind: "upper", moves: [
      ex("shoulder-press", "Seated dumbbell press", 2, 8, 12, { big: 1, swaps: ["Incline push-up", "Floor push-up"], cue: "Ribs down. Press slightly forward of the ears." }),
      ex("one-arm-pulldown", "One-arm cable pulldown", 3, 10, 15, { move: "pulldown-one", side: 1, swaps: ["Anchored band pulldown"], cue: "Reach long, then pull the elbow to the hip." }),
      ex("push-up", "Push-up", 2, 8, 15, { body: 1, swaps: ["Incline push-up"], cue: "Use an incline if you need it." }),
      ex("row", "Chest-supported row", 2, 10, 15, { swaps: ["Anchored band row"], cue: "Chest stays on the pad." }),
      ex("lateral-raise-db", "Dumbbell lateral raise", 3, 12, 20, { move: "lateral-raise", iso: 1, swaps: ["Light band raise", "Water-bottle raise"], cue: "Light enough to own the lowering." }),
      ex("curl", "Dumbbell curl", 2, 10, 15, { iso: 1, swaps: ["Band curl"], cue: "Elbows still." }),
      ex("pressdown", "Cable pressdown", 2, 10, 15, { iso: 1, swaps: ["Band pressdown", "Close-grip push-up"], cue: "Full lockout, slow return." }) ] },
    sat: { title: "Sprint day", focus: "Sprints and posing", kind: "easy", posing: "15 min: full run-through, hold each pose 15 sec", moves: [] },
    sun: { title: "Rest and check-in", focus: "Optional easy walk", kind: "rest", cardio: "Optional easy walk and the morning routine.", moves: [] },
  };
  // Four cardio sessions a week. The jog and the sprints sit four days apart, and nothing hard on the legs lands the day before a leg day.
  // zone = the average heart rate to aim for, estimated from age. amount = minutes, or rounds for sprints.
  const at = (w, ...v) => v[w - 1];
  const CARDIO = {
    tue: (w) => ({ type: "Jog", amount: at(w, 20, 20, 25, 25, 30, 20), unit: "min", zone: [125, 142], work: at(w, 20, 20, 25, 25, 30, 20) + " min, steady", cue: "After lifting. A pace you can hold. Knee or foot complaining? Do it on the bike." }),
    wed: (w) => ({ type: "Incline treadmill", amount: at(w, 25, 30, 30, 35, 40, 25), unit: "min", zone: [115, 133], work: at(w, 25, 30, 30, 35, 40, 25) + " min at 8–12% incline, 2.8–3.3 mph", cue: "Hands off the rails. Lower the incline before you hold on." }),
    fri: (w) => ({ type: "Stair stepper", amount: at(w, 15, 15, 20, 20, 25, 15), unit: "min", zone: [125, 142], work: at(w, 15, 15, 20, 20, 25, 15) + " min, steady", cue: "After lifting. Stand tall, whole foot on the step, push through the glutes." }),
    sat: (w) => ({ type: "Sprints", amount: at(w, 6, 6, 8, 8, 10, 4), unit: "rounds", zone: [134, 151], work: at(w, "6 rounds: 15 sec fast, 90 sec walk", "6 rounds: 20 sec fast, 90 sec walk", "8 rounds: 20 sec fast, 90 sec walk", "8 rounds: 20 sec fast, 75 sec walk", "10 rounds: 20 sec fast, 75 sec walk", "4 rounds: 15 sec easy, 90 sec walk"), cue: "Eat first and warm up 8 minutes. Fast, about 80%, not all-out. Knee or foot complaining? Do them on the bike. Stop if you feel lightheaded." }),
  };
  const cardio = (id) => { const { week, day } = split(id); return CARDIO[day]?.(week) || null; };
  const zoneOf = (bpm, [lo, hi]) => (bpm < lo ? "Under" : bpm > hi ? "Over" : "In zone");
  const PHASE = {
    1: { name: "Set baselines", rir: "3", floor: 3, text: "Use about 3 reps in reserve. Log loads, reps and the range you tolerate. Take baseline photos and a waist measurement if you want them." },
    2: { name: "Build reps", rir: "2–3", floor: 2, text: "Every exercise goes to at least 3 sets. Add a rep where you have one, inside each exercise’s range." },
    3: { name: "Add load where earned", rir: "2", floor: 2, text: "When every work set reaches the top of the range at target effort with good form, take the smallest weight jump next time and return toward the low end." },
    4: { name: "Add targeted volume", rir: "2", floor: 2, text: "Hip thrusts, pulldowns and lateral raises go to 4 sets. If energy, joints or performance are slipping, repeat Week 3 instead." },
    5: { name: "Consolidate", rir: "2", floor: 2, text: "Keep the volume you tolerated in Week 4. Compounds stay at about 2 in reserve. The last set of an isolation exercise may reach 1. Compare with Week 1." },
    6: { name: "Recover and reassess", rir: "3–4", floor: 3, text: "Fewer sets, 3–4 in reserve. Repeat photos and waist under similar conditions, then compare averages, performance and symptoms." },
  };
  const MORNING = [
    { title: "March and breathe", work: "Easy march or seated march, then 4 slow back-lying breaths", cue: "Exhale fully and let the ribs settle over the pelvis.", swap: "Seated march" },
    { title: "Bridges and hips", work: "8–10 glute bridges, then 8 side-lying hip abductions per side", cue: "Pause one second on the bridge. Keep hips stacked on the leg lift.", swap: "Smaller bridge range" },
    { title: "Core", work: "5 dead-bug heel taps per side, then a 15–20 second side plank per side", cue: "Keep the low back quiet.", swap: "Bent-knee plank or supine brace" },
    { title: "Shoulder blades", work: "8–10 wall slides, then 8 scapular wall push-ups", cue: "Move the shoulder blades smoothly.", swap: "Shorter wall slides" },
    { title: "Hinge and stand", work: "8 unloaded hip hinges, then 6 supported sit-to-stands if comfortable", cue: "Use a shallow range.", swap: "8 more bridges if the knee or foot objects" },
  ];
  // Easy wake-up drills for each target area. No load, effort 3 to 4 of 10.
  const WAKE = {
    glutes: { title: "Glutes", work: "8–10 glute bridges", cue: "Pause one second at the top.", swap: "Smaller bridge range" },
    hips: { title: "Lateral hips", work: "8 side-lying hip abductions per side", cue: "Hips stacked. Slow on the way down.", swap: "Clamshells" },
    abs: { title: "Core", work: "5 dead-bug heel taps per side, then a 15–20 second side plank per side", cue: "Keep the low back quiet.", swap: "Bent-knee plank or supine brace" },
    delts: { title: "Shoulders", work: "8–10 wall slides, then 8 slow arm circles each way", cue: "No shrug.", swap: "Shorter wall slides" },
    lats: { title: "Lats", work: "10 standing arm sweeps, overhead to hips, then 3 slow overhead reaches per side", cue: "Press the palms back and keep the ribs down.", swap: "Child’s pose reach" },
    chest: { title: "Chest", work: "8 scapular wall push-ups, then 6 easy wall push-ups", cue: "Move the shoulder blades smoothly.", swap: "Doorway chest stretch" },
    arms: { title: "Arms", work: "10 slow empty-hand curls, then 6 close-hand wall push-ups", cue: "Full range, no strain.", swap: "Wrist and elbow circles" },
    quads: { title: "Quads", work: "6 supported sit-to-stands in a shallow range", cue: "Stop short of any knee or foot discomfort.", swap: "8 seated knee straightens" },
    hams: { title: "Hamstrings", work: "8 unloaded hip hinges", cue: "Hips back, soft knees.", swap: "8 easy bridges" },
    calves: { title: "Calves and ankles", work: "8 ankle rocks per side, then 10 slow supported calf raises", cue: "Even pressure through the foot.", swap: "Seated calf raises" },
  };
  const LOOSEN = [
    { title: "Spine", work: "6 cat-cows, then 5 open-book rotations per side", cue: "Breathe out into each turn.", swap: "Seated rotations" },
    { title: "Hips and ankles", work: "5 slow hip circles per side, then 8 ankle rocks per side", cue: "Stay in an easy range.", swap: "Seated ankle circles" },
    { title: "Upper back", work: "8 wall slides, then 5 slow shoulder rolls each way", cue: "Long neck.", swap: "Shoulder rolls only" },
  ];
  const BODY = {
    glutes: { name: "Glutes", where: "Gluteus maximus, main rear priority", front: false, moves: ["hip-thrust", "glute-bridge", "kickback"], lead: "hip-thrust", next: "lower", cue: "Ribs down, full squeeze at the top, one-second pause." },
    hips: { name: "Lateral hips", where: "Gluteus medius, upper side of the hip", moves: ["hip-abduction"], lead: "hip-abduction", next: "lower", symptoms: /hip|knee|foot/i, cue: "Hips stacked. Hold the open position for a beat." },
    abs: { name: "Abs", where: "Front abdominal wall", front: true, moves: ["reverse-crunch", "cable-crunch"], lead: "cable-crunch", next: "lower", extra: "Dead bug (morning routine)", cue: "Control the pelvis and finish each rep with a full exhale." },
    delts: { name: "Side + rear delts", where: "Lateral and rear shoulder", moves: ["lateral-raise", "rear-delt-fly"], lead: "lateral-raise", next: "upper", cue: "Lead with the elbow. No shrug." },
    lats: { name: "Lats", where: "Sides of the back", moves: ["pulldown", "pulldown-one", "row"], lead: "pulldown", next: "upper", cue: "Reach long, then drive the elbow down to the hip." },
    chest: { name: "Chest", where: "Upper and mid chest", moves: ["incline-press", "push-up"], lead: "incline-press", next: "upper", cue: "Shoulder blades set. Control the lowering." },
    arms: { name: "Arms", where: "Biceps and triceps", moves: ["curl", "pressdown"], lead: "curl", next: "upper", cue: "Elbows still, full range." },
    quads: { name: "Quads", where: "Front of the thigh", moves: ["leg-press", "leg-extension"], lead: "leg-press", next: "lower", symptoms: /knee|foot/i, cue: "Comfortable range only." },
    hams: { name: "Hamstrings", where: "Back of the thigh", moves: ["db-rdl", "leg-curl"], lead: "db-rdl", next: "lower", cue: "Hips back. Slow on the way down." },
    calves: { name: "Calves", where: "Back of the lower leg", moves: ["calf-raise"], lead: "calf-raise", next: "lower", symptoms: /foot/i, cue: "Full stretch, pause at the top." },
  };

  // Food per 100 g: kcal, protein, carbs, fat. Reference values. His own labels override them.
  const FOODS = {
    oats: ["Oats (dry)", 379, 13.2, 67.7, 6.5], yogurt: ["Plain Greek yogurt, nonfat", 59, 10.2, 3.6, .4], banana: ["Banana", 89, 1.1, 22.8, .3], pb: ["Peanut butter", 588, 25, 20, 50],
    chicken: ["Chicken breast (cooked)", 165, 31, 0, 3.6], rice: ["White rice (cooked)", 130, 2.7, 28.2, .3], beans: ["Beans (cooked)", 127, 8.7, 22.8, .5], veg: ["Mixed vegetables", 40, 2, 8, .3], oil: ["Olive oil", 884, 0, 0, 100],
    whey: ["Whey powder", 400, 78, 8, 6], salmon: ["Salmon (cooked)", 206, 22.1, 0, 12.4], potato: ["Potatoes (cooked)", 87, 1.9, 20.1, .1],
    eggs: ["Whole eggs", 143, 12.6, .7, 9.5], whites: ["Egg whites", 52, 10.9, .7, .2], beef: ["Lean beef (cooked)", 200, 29, 0, 9], berries: ["Mixed berries", 50, .8, 12, .4], whitefish: ["White fish (cooked)", 105, 23, 0, 1], toast: ["Bread, toasted", 290, 10, 52, 4],
  };
  const MEALS = {
    breakfast: { name: "Breakfast", options: { base: ["Oats, yogurt, banana", [["oats", 60], ["yogurt", 250], ["banana", 118], ["pb", 16]]], eggs: ["Eggs, egg whites, oats", [["eggs", 100], ["whites", 150], ["oats", 60], ["banana", 118]]] } },
    lunch: { name: "Lunch", options: { base: ["Chicken, arroz e feijão", [["chicken", 125], ["rice", 230], ["beans", 100], ["veg", 150], ["oil", 10]]], beef: ["Lean beef, arroz e feijão", [["beef", 125], ["rice", 230], ["beans", 100], ["veg", 150], ["oil", 4]]] } },
    snack: { name: "Pre-lift snack", note: "30–90 minutes before training as tolerated. If a meal already covered the session, have it after. Training early? Banana or toast and water first, breakfast after.",
      options: { base: ["Banana and whey", [["banana", 118], ["whey", 30]]], yogurt: ["Greek yogurt and fruit", [["yogurt", 230], ["banana", 100]]] } },
    dinner: { name: "Dinner", options: { base: ["Salmon and potatoes", [["salmon", 125], ["potato", 300], ["veg", 150], ["oil", 5]]], fish: ["White fish and potatoes", [["whitefish", 130], ["potato", 300], ["veg", 150], ["oil", 18]]], beef: ["Lean beef and potatoes", [["beef", 120], ["potato", 300], ["veg", 150], ["oil", 9]]] } },
  };
  const FOCUS = ["glutes", "hips", "abs", "delts", "lats"];
  const TARGETS = { kcal: 2200, protein: 150, carbs: 275, fat: 55 };

  // Dates are plain YYYY-MM-DD text. "Today" always comes from the one dashboard time zone.
  const today = (zone, now = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const addDays = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
  const gap = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
  const isDate = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && addDays(d, 0) === d;
  const label = (date, more = {}) => new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC", ...more }).format(Date.parse(date + "T00:00:00Z"));
  const nextMonday = (date) => { const d = new Date(date + "T00:00:00Z").getUTCDay(); return addDays(date, (8 - d) % 7); };

  const ORDER = WEEKS.flatMap((w) => DAYS.map((d) => "w" + w + "/" + d));
  const split = (id) => ({ week: Number(id[1]), day: id.slice(3) });
  const lower = (id) => PLAN[split(id).day].kind === "lower";
  const layOut = (start) => Object.fromEntries(ORDER.map((id, i) => [id, addDays(start, i)]));

  // Returns a plain-words problem, or null when the calendar is fine. Finished sessions are never moved.
  function problem(dates, closed = {}) {
    const open = ORDER.filter((id) => !closed[id]), used = new Map();
    for (const id of open) { if (used.has(dates[id])) return `${label(dates[id])} would have two sessions.`; used.set(dates[id], id); }
    const legs = ORDER.filter((id) => lower(id) && closed[id] !== "skipped").map((id) => [dates[id], id]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    for (let i = 1; i < legs.length; i++) if (gap(legs[i - 1][0], legs[i][0]) < 2 && !(closed[legs[i][1]] && closed[legs[i - 1][1]]))
      return `Lower-body sessions on ${label(legs[i - 1][0])} and ${label(legs[i][0])} are too close. Leave at least one full day between them.`;
    return null;
  }
  // rest=false moves one session (swapping with whatever is on that day). rest=true shifts it and everything after it.
  function move(dates, id, to, rest, closed = {}) {
    if (closed[id]) return { error: "This session is already closed. Reopen it to move it." };
    if (!isDate(to)) return { error: "Choose a date." };
    const next = { ...dates }, by = gap(dates[id], to);
    if (!by) return { error: "It is already on that day." };
    if (rest) { for (const other of ORDER) if (!closed[other] && dates[other] >= dates[id]) next[other] = addDays(dates[other], by); }
    else { const there = ORDER.find((o) => o !== id && dates[o] === to); if (there && closed[there]) return { error: `${label(to)} already has a finished session.` }; if (there) next[there] = dates[id]; next[id] = to; }
    const error = problem(next, closed);
    return error ? { error } : { dates: next };
  }
  function restart(dates, start, closed = {}) {
    if (!isDate(start)) return { error: "Choose a start date." };
    const fresh = layOut(start), next = { ...fresh }, done = ORDER.filter((id) => closed[id]);
    for (const id of done) next[id] = dates?.[id] || fresh[id];
    const last = done.map((id) => next[id]).sort().pop(), first = ORDER.filter((id) => !closed[id]).map((id) => next[id]).sort()[0];
    if (last && first && first <= last) return { error: `You have finished sessions through ${label(last)}. Pick a start date that puts what’s left after that, or shift the schedule instead.` };
    const error = problem(next, closed);
    return error ? { error } : { dates: next };
  }

  const movesFor = (day, edits = {}) => PLAN[day].moves.map((m) => ({ ...m, ...(edits[day + "." + m.key] || {}) }));
  // Week 1 sets baselines. Weeks 2 to 5 give every exercise at least 3 sets, and the main lifts go to 4 in Weeks 4 and 5 unless he holds them. Week 6 recovers.
  const MAIN = ["hip-thrust", "pulldown", "lateral-raise-cable", "lateral-raise-db"];
  function setsFor(day, m, week, steady) {
    if (week === 6) return Math.max(1, m.sets - 1);
    if (week === 1) return m.sets;
    return Math.max(m.sets, 3, steady && week > 3 && MAIN.includes(m.key) ? 4 : 0);
  }
  const reps = (s) => (s.left || s.right ? Math.min(s.left || 0, s.right || 0) : s.reps);
  const effort = (week, m, n, total) => (week === 5 && m.iso && n === total ? "1–2" : PHASE[week].rir);
  // What to do next, from the last time this same exercise was done on this same day of the plan.
  function advice(m, last, week) {
    if (!last?.length) return week === 1 ? "First time: find a load that leaves about 3 good reps." : "No earlier log. Start light and find the target effort.";
    if (week === 6) return "Hold or drop the load. Stop with 3–4 good reps left.";
    const top = last.every((s) => reps(s) >= m.hi && (s.rir === null || s.rir === undefined || s.rir >= PHASE[Math.max(1, week - 1)].floor)), full = last.length >= m.sets;
    if (top && full) return week >= 3 ? (m.body ? "You earned it: use a harder version or a small load, back near " + m.lo + " reps." : "You earned it: smallest weight jump, back near " + m.lo + " reps.") : "Top of the range. Hold the load this week and keep the reps clean.";
    return "Same load. Try for one more rep than last time.";
  }

  const KG = .45359237;
  const toKg = (v, unit) => (unit === "lb" ? v * KG : v), fromKg = (kg, unit) => (unit === "lb" ? kg / KG : kg);
  const toCm = (v, unit) => (unit === "in" ? v * 2.54 : v), fromCm = (cm, unit) => (unit === "in" ? cm / 2.54 : cm);
  const tidy = (n, d = 1) => String(Math.round(n * 10 ** d) / 10 ** d);
  const load = (s, unit) => (s.kg === null || s.kg === undefined ? "Bodyweight" : (s.unit === unit && s.typed !== undefined ? tidy(s.typed, 2) : tidy(fromKg(s.kg, unit))) + " " + unit);

  const totals = (items, foods) => items.reduce((t, [key, g]) => { const f = foods[key]; if (f) ["kcal", "protein", "carbs", "fat"].forEach((k, i) => { t[k] += f[i + 1] * g / 100; }); return t; }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  // Seven-day average ending on a date. Needs at least three weigh-ins.
  function average(weights, end) { const rows = weights.filter(([d]) => d <= end && gap(d, end) < 7); return { count: rows.length, value: rows.length >= 3 ? rows.reduce((t, [, v]) => t + v, 0) / rows.length : null }; }

  const trains = (id, edits) => { const moves = id ? movesFor(split(id).day, edits).map((m) => m.move) : []; return Object.keys(BODY).filter((k) => BODY[k].moves.some((m) => moves.includes(m))); };
  // The morning wakes up target areas without tiring them: nothing trained yesterday, and today's gym areas only get a half dose.
  function morning(targets, todayId, yesterdayId, edits = {}, felt = []) {
    const sore = [...new Set([...trains(yesterdayId, edits), ...felt])], gym = trains(todayId, edits), rested = targets.filter((k) => WAKE[k] && !sore.includes(k)), mine = [...rested.filter((k) => !gym.includes(k)), ...rested.filter((k) => gym.includes(k))].slice(0, 3);
    const middle = mine.map((k) => ({ ...WAKE[k], area: k, ...(gym.includes(k) ? { work: WAKE[k].work + ". Do about half", cue: "Just wake it up. You train it today." } : {}) })), spare = [...LOOSEN];
    while (middle.length < 3) middle.push(spare.shift());
    return { blocks: [MORNING[0], ...middle, spare.shift() || LOOSEN[0]], areas: mine, resting: targets.filter((k) => sore.includes(k)) };
  }
  // The one exercise that gets an extra set when photos show an area is behind. Each sits on a different part of the week.
  const easy = (id) => !PLAN[split(id).day].moves.length;
  // A session he could not do waits for him. It takes the new day, the sessions behind it slide one day each, and the next
  // easy day absorbs the delay, so nothing is lost and the block does not get longer. If that crowds leg days, everything shifts.
  function hold(dates, id, to, closed = {}) {
    if (closed[id]) return { error: "This session is already closed." };
    const next = { ...dates }; let carry = id, at = to, absorbed = null;
    for (let i = 0; i < 60; i++) {
      const there = ORDER.find((o) => o !== carry && dates[o] === at && o !== id);
      if (there && closed[there]) { at = addDays(at, 1); continue; }
      next[carry] = at; if (!there) break;
      if (easy(there)) { next[there] = dates[id]; absorbed = there; break; }
      carry = there; at = addDays(at, 1);
    }
    if (!problem(next, closed)) return { dates: next, absorbed };
    return move(dates, id, to, true, closed);
  }
  // What falls on any date. Past the last week the same six weeks repeat as a plan, until a new block is really started.
  function onDay(dates, date) {
    const id = ORDER.find((o) => dates[o] === date); if (id) return { id, ahead: 0 };
    const end = Object.values(dates).sort().pop(); if (date <= end) return null;
    const n = gap(end, date) - 1; return { id: ORDER[n % ORDER.length], ahead: 1 + Math.floor(n / ORDER.length) };
  }
  const TUNE = { quads: ["thu", "leg-press"], delts: ["tue", "rear-delt-fly"], lats: ["tue", "row"], abs: ["thu", "cable-crunch"], glutes: ["thu", "glute-bridge"], hips: ["mon", "hip-abduction"], hams: ["thu", "leg-curl"], chest: ["fri", "push-up"], arms: ["fri", "curl"], calves: ["mon", "calf-raise-a"] };
  const TUNE_MAX = 3;
  // An accepted tweak adds one set from its starting week through Week 5. Week 6 always recovers, and nothing goes past one extra set.
  const tuned = (day, key, week, tweaks = {}) => { const t = tweaks[day + "." + key]; return t && !t.no && week >= t.from && week < 6 ? 1 : 0; };
  const countSets = (day, m, week, steady, tweaks) => { const base = setsFor(day, m, week, steady); return week === 6 ? base : Math.min(5, base + tuned(day, m.key, week, tweaks)); };
  // What the photos say to change. He accepts or declines every line; finished sessions are never touched.
  function tune(review, { week, tweaks = {}, sore = [], edits = {} }) {
    if (!review) return [];
    const from = Math.max(2, week + 1), live = Object.entries(tweaks).filter(([, t]) => !t.no), behind = review.behind.filter((b) => TUNE[b.area]); let room = TUNE_MAX - live.length;
    const rows = behind.map((b) => {
      const [day, key] = TUNE[b.area], id = day + "." + key, m = movesFor(day, edits).find((x) => x.key === key), t = tweaks[id], row = { ...b, id, day, key, name: m.name, sets: setsFor(day, m, Math.min(5, from), false), from };
      if (t && !t.no) return { ...row, from: t.from, state: sore.includes(b.area) ? "ease" : "on" };
      if (t?.no === review.date) return { ...row, state: "no" };
      if (sore.includes(b.area)) return { ...row, state: "sore" };
      if (from > 5) return { ...row, state: "late" };
      return { ...row, state: room-- > 0 ? "offer" : "full" };
    });
    const back = live.filter(([, t]) => !behind.some((b) => b.area === t.area) && !review.unseen.includes(t.area)).map(([id, t]) => { const [day, key] = id.split("."), m = movesFor(day, edits).find((x) => x.key === key); return { area: t.area, id, day, key, name: m.name, sets: setsFor(day, m, Math.max(2, Math.min(5, week + 1)), false), state: "back" }; });
    return [...rows, ...back];
  }
  // Work sets each muscle gets in a week, so a target never grows at the cost of the rest.
  const balance = (week, steady, tweaks, edits = {}) => Object.fromEntries(Object.keys(BODY).map((k) => [k, DAYS.reduce((t, day) => t + movesFor(day, edits).filter((m) => BODY[k].moves.includes(m.move)).reduce((n, m) => n + countSets(day, m, week, steady, tweaks), 0), 0)]));
  const api = { cardio, CARDIO, zoneOf, MAIN, balance, onDay, hold, easy, trains, TUNE, countSets, tuned, tune, morning, DAYS, WEEKS, PLAN, PHASE, MORNING, BODY, FOODS, MEALS, TARGETS, FOCUS, ORDER, split, today, addDays, gap, isDate, label, nextMonday, layOut, problem, move, restart,
    movesFor, setsFor, reps, effort, advice, toKg, fromKg, toCm, fromCm, tidy, load, totals, average, lower };
  globalThis.LifestyleFitnessCore = api;
})();
