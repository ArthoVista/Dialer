#!/usr/bin/env node
/**
 * Smoke load probe (Stage 9). NOT a certification.
 *
 * Usage:
 *   node scripts/load-test.mjs [baseUrl] [concurrency] [seconds] [email] [password]
 * Defaults: http://127.0.0.1:3000 30 15 dev-seed-creds via env LOAD_EMAIL / LOAD_PASSWORD.
 *
 * It signs in once, then hammers read-only + heartbeat endpoints with the
 * given concurrency and reports latency percentiles and error counts.
 * Run only against a local/dev instance on a dev database.
 */

const base = (process.argv[2] ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const concurrency = Number(process.argv[3] ?? 30);
const seconds = Number(process.argv[4] ?? 15);
const email = process.argv[5] ?? process.env.LOAD_EMAIL ?? "";
const password = process.argv[6] ?? process.env.LOAD_PASSWORD ?? "";

if (!email || !password) {
  console.error("Set LOAD_EMAIL and LOAD_PASSWORD (dev seed account) or pass them as args 4/5.");
  process.exit(2);
}

async function login() {
  // Fetch login page to get a session cookie jar via manual header handling.
  const res = await fetch(`${base}/login`, { redirect: "manual" });
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  // Server action login is complex; instead use the documented dev flow:
  // POST form to the login action endpoint is not a plain route, so we rely
  // on being given a pre-authenticated cookie in LOAD_COOKIE.
  return cookie;
}

const cookie = process.env.LOAD_COOKIE ?? (await login());
if (!cookie || !cookie.includes("=")) {
  console.error("No session cookie. Set LOAD_COOKIE to a signed-in arthovista_session cookie value (header style name=value).");
  process.exit(2);
}

const paths = ["/api/health", "/reports?preset=TODAY", "/follow-ups", "/call-history", "/dashboard"];
const lat = [];
let errors = 0;
let total = 0;
const stopAt = Date.now() + seconds * 1000;

async function worker(id) {
  let i = id;
  while (Date.now() < stopAt) {
    const path = paths[i % paths.length];
    i += concurrency;
    const t0 = performance.now();
    try {
      const res = await fetch(`${base}${path}`, {
        headers: { cookie, "x-correlation-id": `load-${id}` },
        redirect: "manual",
      });
      total += 1;
      if (res.status >= 500) errors += 1;
      await res.arrayBuffer();
    } catch {
      errors += 1;
      total += 1;
    }
    lat.push(performance.now() - t0);
  }
}

await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i)));
lat.sort((a, b) => a - b);
const pct = (p) => (lat.length ? Math.round(lat[Math.floor((p / 100) * lat.length)] ?? lat[lat.length - 1]) : 0);
console.log(JSON.stringify({
  base, concurrency, seconds, total, errors,
  p50ms: pct(50), p95ms: pct(95), p99ms: pct(99),
  maxMs: lat.length ? Math.round(lat[lat.length - 1]) : 0,
}, null, 2));
