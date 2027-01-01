// The underwriter's arithmetic on what was read from a client's papers. Plain functions: nothing here reads or writes anything.
// deno-lint-ignore-file no-explicit-any
const n = (v: unknown): number => { const x = Number(String(v ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(x) ? x : 0; };
const has = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== "";
const r0 = (v: number) => Math.round(v), sum = (a: number[]) => a.reduce((t, x) => t + x, 0);
const month = (s: string) => /^\d{4}-\d{2}/.test(s ?? "") ? s.slice(0, 7) : "";
const DAY = 864e5;

/** Past due, collections, charge-offs and late payments, one bureau at a time. Same account on two bureaus is one debt, so bureaus are never added together. */
export function credit(reads: { facts: any; added: string }[], today = new Date()) {
  const latest = new Map<string, any>();
  for (const r of [...reads].sort((a, b) => a.added < b.added ? 1 : -1)) { const b = r.facts?.bureau || "report"; if (r.facts && !latest.has(b)) latest.set(b, r); }
  const all = [...latest].map(([bureau, { facts: f, added }]) => {
    const acc: any[] = f.accounts ?? [], brief = (a: any) => ({ name: a.name, for: a.original_creditor || undefined, type: a.type, balance: has(a.balance) ? n(a.balance) : undefined, past_due: n(a.past_due) || undefined, medical: a.medical || undefined, status: a.status || undefined });
    const coll = acc.filter(a => a.collection), off = acc.filter(a => a.charged_off), behind = acc.filter(a => n(a.past_due) > 0 && !a.collection && !a.charged_off);
    const lates = acc.flatMap(a => (a.late ?? []).filter((l: any) => month(l.month)).map((l: any) => { const [y, m] = l.month.split("-").map(Number); return { account: a.name, month: l.month.slice(0, 7), days_late: +l.days, ago: Math.max(0, Math.floor((today.getTime() - Date.UTC(y, m, 0)) / DAY)) }; })).sort((a, b) => a.ago - b.ago);
    const within = (d: number) => lates.filter(l => l.ago <= d).length;
    const byAccount = acc.map(a => ({ a, l: (a.late ?? []).filter((x: any) => lates.some(y => y.account === a.name && y.month === x.month?.slice(0, 7) && y.ago <= 730)).sort((x: any, y: any) => x.month < y.month ? 1 : -1) })).filter(x => x.l.length)
      .map(({ a, l }) => ({ account: a.name, closed: a.closed || undefined, times_late: l.length, newest: l[0].month, oldest: l[l.length - 1].month, worst_days_late: Math.max(...l.map((x: any) => +x.days)), newest_days_late: +l[0].days })).sort((x, y) => x.newest < y.newest ? 1 : -1);
    // FHA: non-medical collections that add up to $2,000 or more count as 5% of the balance a month. Charge-offs don't.
    const counted = coll.filter(a => !a.medical && !a.charged_off), owed = sum(counted.map(a => n(a.balance)));
    const old = has(f.report_date) ? Math.floor((today.getTime() - Date.parse(f.report_date)) / DAY) : undefined;
    return { bureau, report_date: f.report_date || undefined, uploaded: added?.slice(0, 10), score_on_report: has(f.score) ? n(f.score) : undefined,
      past_due_now: behind.length ? behind.map(brief) : "none", collections: coll.length ? coll.map(brief) : "none", charge_offs_still_owed: off.some(a => n(a.balance) > 0) ? off.filter(a => n(a.balance) > 0).map(brief) : "none", charge_offs_paid_or_settled: off.some(a => !n(a.balance)) ? off.filter(a => !n(a.balance)).map(brief) : "none",
      late_payments: { in_last_30_days: within(30), in_last_60_days: within(60), in_last_90_days: within(90), in_last_12_months: within(365), in_last_24_months: within(730), last_24_months_by_account: byAccount,
        older_printed_counts: acc.filter(a => n(a.times_30) + n(a.times_60) + n(a.times_90) > 0).slice(0, 15).map(a => ({ account: a.name, times_30: n(a.times_30), times_60: n(a.times_60), times_90: n(a.times_90) })),
        note: old !== undefined && old > 30 ? `The report is ${old} days old, so it can't show anything later than that.` : undefined },
      public_records: f.public_records?.length ? f.public_records : "none", fha_collections: { non_medical_total: r0(owed), adds_monthly: owed >= 2000 ? r0(owed * .05) : 0, rule: owed >= 2000 ? "FHA: $2,000 or more, so pay it off, get a payment plan, or count 5 percent of the balance a month" : "FHA: under $2,000, nothing added" },
      check: f.problem || undefined };
  });
  return all.length ? all : undefined;
}

/** Schedule C cash flow the way Form 1084 does it: net profit, plus paper losses, less meals and one-time income. Two years over 24 months; a lower newer year is used by itself. */
export function taxes(reads: { facts: any; added: string }[]) {
  const by = new Map<number, any>(), notes: string[] = [];
  for (const r of [...reads].sort((a, b) => a.added < b.added ? 1 : -1)) { const y = n(r.facts?.year); if (y > 2000) { if (!by.has(y)) by.set(y, r.facts); else notes.push(`More than one ${y} return is uploaded; the newest upload is used.`); } }
  if (!by.size) return undefined;
  const years = [...by].sort((a, b) => b[0] - a[0]).slice(0, 2).map(([year, f]) => {
    const biz = (f.businesses ?? []).map((b: any) => {
      const plus = { depreciation: n(b.depreciation), depletion: n(b.depletion), home_office: n(b.home_office), amortization: n(b.amortization), casualty: n(b.casualty) }, less = Math.abs(n(b.meals_disallowed)) + n(b.one_time_income), back = sum(Object.values(plus));
      return { business: b.name, gross_receipts: has(b.gross_receipts) ? n(b.gross_receipts) : undefined, net_profit: has(b.net_profit) ? n(b.net_profit) : undefined, added_back: back ? Object.fromEntries(Object.entries(plus).filter(x => x[1])) : undefined, taken_out: less || undefined, income_for_the_year: r0(n(b.net_profit) + back - less), business_miles: n(b.business_miles) || undefined, other_versions_in_file: b.copies || undefined };
    });
    return { year, wages: has(f.wages) ? n(f.wages) : undefined, businesses: biz, self_employed_total: r0(sum(biz.map((b: any) => b.income_for_the_year))), rental_net: has(f.rental_net) ? n(f.rental_net) : undefined, k1: f.k1?.length ? f.k1 : undefined, check: f.problem || undefined };
  });
  const own = years.filter(y => y.businesses.length), [a, b] = own; let result: any = { self_employed: "No Schedule C business on these returns." };
  if (a) {
    const two = b && a.year - b.year === 1, avg = two ? (a.self_employed_total + b.self_employed_total) / 24 : null, down = two && a.self_employed_total < b.self_employed_total;
    const use = two && !down ? avg! : a.self_employed_total / 12;
    result = { math: two ? `${a.year} $${a.self_employed_total} plus ${b.year} $${b.self_employed_total}, divided by 24 months` : `${a.year} $${a.self_employed_total} divided by 12 months`, average_24_months: avg === null ? undefined : r0(avg), monthly_income_to_use: use > 0 ? r0(use) : 0,
      monthly_loss_to_subtract: use < 0 ? r0(-use) : undefined, why: use <= 0 ? "The returns show a loss, so there is no income to use, and a lender may take the loss off their other income." : down ? "The newer year is lower, so a lender uses the newer year over 12 months, not the average." : two ? "The newer year is the same or higher, so the 24 month average is used." : "Only one year is in. Most lenders want two." };
    const names = own.map(y => y.businesses.map((x: any) => String(x.business ?? "").toLowerCase()).sort().join("|"));
    if (two && names[0] !== names[1]) notes.push("The businesses are not the same in both years. A lender will want to know if the old one closed, and may not average them together.");
  }
  if (years.some(y => y.k1)) notes.push("There is a K-1. A lender needs the business returns to work that income out.");
  if (own.some(y => y.businesses.some((x: any) => x.business_miles))) notes.push("Business miles are shown. A lender can add back part of the mileage deduction; it isn't in this number.");
  return { years, ...result, notes: notes.length ? [...new Set(notes)] : undefined };
}

const COUNT = new Set(["business", "cash"]), SKIP: Record<string, string> = { payroll: "paychecks (counted as job income instead)", person: "Zelle, Venmo or Cash App from people (needs an explanation)", own_transfer: "transfers from their own accounts", loan_or_advance: "loans and advances", refund: "refunds and returns", benefits: "benefits and tax refunds", gift: "gifts", other: "unclear deposits" };
/** 12 month bank statement loan: eligible deposits over 12. Personal accounts count in full; business accounts lose an expense share, then the ownership share. */
export function bankIncome(reads: { facts: any; added: string }[], own = 100, costs = 50) {
  const good = reads.filter(r => month(r.facts?.to)); if (!good.length) return undefined;
  const ms = [...new Set(good.map(r => month(r.facts.to)))].sort(), last = ms[ms.length - 1], want: string[] = [];
  for (let i = 11; i >= 0; i--) { const [y, m] = last.split("-").map(Number), d = new Date(Date.UTC(y, m - 1 - i, 1)); want.push(d.toISOString().slice(0, 7)); }
  const missing = want.filter(m => !ms.includes(m)), have = 12 - missing.length, seen = new Set<string>(), skip: Record<string, number> = {}, rows: Record<string, { personal: number; business: number }> = {}; let big: any[] = [], over = 0;
  for (const { facts: f } of good) {
    const m = month(f.to), kind = f.account === "business" ? "business" : "personal", mark = [m, kind, f.ending_balance, f.total_deposits].join("|");
    if (!want.includes(m) || seen.has(mark)) continue; seen.add(mark); over += n(f.overdrafts); // the same statement uploaded twice counts once
    const row = rows[m] ??= { personal: 0, business: 0 };
    for (const d of f.deposits ?? []) { const a = n(d.amount); if (a <= 0) continue; if (COUNT.has(d.kind)) { row[kind] += a; big.push({ month: m, from: d.from, amount: a }); } else skip[SKIP[d.kind] ?? SKIP.other] = (skip[SKIP[d.kind] ?? SKIP.other] ?? 0) + a; }
  }
  const personal = sum(Object.values(rows).map(r => r.personal)), business = sum(Object.values(rows).map(r => r.business)), at = (c: number) => (personal + business * (1 - c / 100) * own / 100) / have, per = (personal + business) / have;
  const t = want.filter(m => rows[m]).map(m => rows[m].personal + rows[m].business), half = Math.floor(t.length / 2), early = half ? sum(t.slice(0, half)) / half : 0, late = half ? sum(t.slice(-half)) / half : 0;
  big = big.filter(d => per > 0 && d.amount > per / 2).sort((a, b) => b.amount - a.amount).slice(0, 6);
  return { months_in: have, months_missing: missing.length ? missing : undefined, can_be_used: missing.length === 0, newest_month: last, eligible_deposits_total: r0(personal + business), average_deposits_a_month: r0(per),
    monthly_income: r0(at(costs)), math: `${business ? `business deposits $${r0(business)} less ${costs} percent for expenses${own < 100 ? `, times ${own} percent ownership` : ""}` : ""}${business && personal ? ", plus " : ""}${personal || !business ? `personal deposits $${r0(personal)} counted in full` : ""}, divided by ${have} months`,
    other_expense_shares: business ? { "15_percent": r0(at(15)), "30_percent": r0(at(30)) } : undefined, left_out: Object.keys(skip).length ? Object.fromEntries(Object.entries(skip).map(([k, v]) => [k, r0(v)])) : undefined, large_deposits_to_explain: big.length ? big : undefined, overdrafts: over || undefined,
    trend: early && late < early * .9 ? "Deposits are going down, which a lender will question." : undefined, for: "Self-employed buyers on a 12 month bank statement loan. Each lender sets its own expense share and rules.", note: missing.length ? `${missing.length} of the last 12 months ${missing.length === 1 ? "is" : "are"} missing, so this is only an early look.` : undefined };
}
