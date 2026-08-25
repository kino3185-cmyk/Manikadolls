import test from "node:test";
import assert from "node:assert/strict";

import { getDropTimeParts } from "./drop-countdown.js";

test("разбивает оставшееся время на дни, часы, минуты и секунды", () => {
  const now = new Date("2026-09-10T10:58:55+03:00");
  const target = new Date("2026-09-12T12:00:00+03:00");

  assert.deepEqual(getDropTimeParts(target, now), {
    days: 2,
    hours: 1,
    minutes: 1,
    seconds: 5,
    state: "upcoming",
  });
});

test("после старта не показывает отрицательные значения", () => {
  const now = new Date("2026-09-12T12:00:01+03:00");
  const target = new Date("2026-09-12T12:00:00+03:00");

  assert.deepEqual(getDropTimeParts(target, now), {
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    state: "live",
  });
});
