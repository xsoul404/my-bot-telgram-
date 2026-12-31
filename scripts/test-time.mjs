// Quick checks for the timezone helpers (run with: npm run test:time).
import assert from "node:assert/strict";
import { parseZonedDateTime, formatLocal, isValidTimeZone, normalizeDigits } from "../src/time.ts";

// Asia/Tehran is UTC+03:30 all year.
let d = parseZonedDateTime("2026-01-05 20:30", "Asia/Tehran");
assert.ok(d, "parse Tehran time");
assert.equal(d.toISOString(), "2026-01-05T17:00:00.000Z");
assert.equal(formatLocal(Math.floor(d.getTime() / 1000), "Asia/Tehran"), "2026-01-05 20:30");

// With seconds.
d = parseZonedDateTime("2026-01-05 20:30:15", "Asia/Tehran");
assert.equal(d.toISOString(), "2026-01-05T17:00:15.000Z");

// Persian digits are accepted.
assert.equal(normalizeDigits("۱۴۰۵/۱۰/۱۵ ۰۸:۰۵"), "1405/10/15 08:05");
d = parseZonedDateTime("۲۰۲۶-۰۱-۰۵ ۲۰:۳۰", "Asia/Tehran");
assert.equal(d.toISOString(), "2026-01-05T17:00:00.000Z");

// UTC and New York (winter = UTC-5, summer = UTC-4).
d = parseZonedDateTime("2026-01-15 12:00", "UTC");
assert.equal(d.toISOString(), "2026-01-15T12:00:00.000Z");
d = parseZonedDateTime("2026-01-15 12:00", "America/New_York");
assert.equal(d.toISOString(), "2026-01-15T17:00:00.000Z");
d = parseZonedDateTime("2026-07-15 12:00", "America/New_York");
assert.equal(d.toISOString(), "2026-07-15T16:00:00.000Z");

// A time just after the spring-forward change in New York.
d = parseZonedDateTime("2026-03-08 03:30", "America/New_York");
assert.equal(d.toISOString(), "2026-03-08T07:30:00.000Z");

// Invalid inputs.
assert.equal(parseZonedDateTime("2026-02-30 10:00", "UTC"), null);
assert.equal(parseZonedDateTime("hello", "UTC"), null);
assert.equal(parseZonedDateTime("2026-01-05", "UTC"), null);
assert.equal(parseZonedDateTime("2026-01-05 25:00", "UTC"), null);

assert.equal(isValidTimeZone("Asia/Tehran"), true);
assert.equal(isValidTimeZone("UTC"), true);
assert.equal(isValidTimeZone("Not/AZone"), false);
assert.equal(isValidTimeZone(""), false);

console.log("time tests passed");
