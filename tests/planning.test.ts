import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getCurrentIsoWeek,
  isoWeekStart,
  parseIsoWeek,
  dateKey,
  weekDates,
} from "../src/lib/isoWeek";
import { parseEntries } from "../src/lib/availability";
import { interval } from "../src/lib/planning/time";
import { optimize } from "../src/lib/planning/optimizer";
import { validateSchedule } from "../src/lib/planning/validator";
import type {
  Employee,
  ShiftNeed,
  PlanningInput,
  Placement,
} from "../src/lib/planning/types";
import { canPlan, canPublish, canOwn } from "../src/lib/access";
import { normalizeEmail } from "../src/lib/auth-adapter";
const days = weekDates(2026, 52),
  base = "2026-12-21";
function emp(id: number, patch: Partial<Employee> = {}): Employee {
  return {
    id,
    companyId: 1,
    active: true,
    planningEnabled: true,
    workRoles: ["bediening", "bar"],
    skills: ["sluiten"],
    contractStart: "2026-01-01",
    contractEnd: null,
    targetWeeklyMinutes: 1200,
    maxWeeklyMinutes: 2400,
    maxDailyMinutes: 720,
    minRestMinutes: 660,
    availability: {},
    fixed: Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [
        i + 1,
        { type: "ALL_DAY", time: null },
      ]),
    ),
    leaves: [],
    ...patch,
  };
}
function shift(id: number, patch: Partial<ShiftNeed> = {}): ShiftNeed {
  return {
    id,
    date: base,
    role: "bediening",
    start: "10:00",
    end: "16:00",
    breakMinutes: 30,
    requiredCount: 1,
    requiredSkills: [],
    editable: true,
    standby: false,
    ...patch,
  };
}
function input(
  employees: Employee[],
  shifts: ShiftNeed[],
  existing: Placement[] = [],
): PlanningInput {
  return { companyId: 1, weekKey: "2026-W52", employees, shifts, existing };
}
test("ISO year rollover and Sunday-start year; strict validation", () => {
  assert.equal(dateKey(isoWeekStart(2023, 1)), "2023-01-02");
  assert.equal(dateKey(isoWeekStart(2020, 53)), "2020-12-28");
  assert.equal(parseIsoWeek("2021-W53"), null);
  assert.equal(parseIsoWeek("2026-W00"), null);
  assert.deepEqual(getCurrentIsoWeek(new Date("2024-12-29T23:30:00Z")), {
    isoYear: 2025,
    isoWeek: 1,
  });
});
test("seven unique dates, valid half-hour availability only", () => {
  const entries = days.map((date) => ({ date, type: "ALL_DAY", time: null }));
  assert.equal(parseEntries(entries, 2026, 52)?.length, 7);
  assert.equal(
    parseEntries([...entries.slice(0, 6), entries[0]], 2026, 52),
    null,
  );
  assert.equal(
    parseEntries(
      entries.map((x, i) =>
        i === 0 ? { ...x, type: "FROM", time: "09:15" } : x,
      ),
      2026,
      52,
    ),
    null,
  );
  assert.equal(parseEntries(entries.slice(1), 2026, 52), null);
});
test("overnight and spring/fall DST actual durations; ambiguous wall times rejected", () => {
  assert.equal(interval("2026-12-27", "23:30", "01:00", 0)?.minutes, 90);
  assert.equal(
    Object.values(interval("2026-12-27", "23:30", "01:00", 0)!.weekMinutes)
      .length,
    2,
  );
  assert.equal(interval("2026-03-29", "01:00", "04:00", 0)?.minutes, 120);
  assert.equal(interval("2026-10-25", "01:00", "04:00", 0)?.minutes, 240);
  assert.equal(interval("2026-03-29", "02:30", "04:00", 0), null);
  assert.equal(interval("2026-10-25", "02:30", "04:00", 0), null);
  assert.equal(interval(base, "10:00", "10:00", 0), null);
});
test("access levels and strict individual ownership", () => {
  const a = { id: 1, companyId: 1, active: true, role: "EMPLOYEE" as const };
  assert.equal(canPlan(a), false);
  assert.equal(canPublish({ ...a, role: "MANAGER" }), false);
  assert.equal(canPlan({ ...a, role: "MANAGER" }), true);
  assert.equal(canPublish({ ...a, role: "OWNER" }), true);
  assert.equal(canPlan({ ...a, active: false, role: "OWNER" }), false);
  assert.equal(canOwn(a, 1, 2), false);
});
test("mail accepts one conventional address only", () => {
  assert.equal(normalizeEmail(" USER@EXAMPLE.TEST "), "user@example.test");
  for (const v of [
    "a@example.test,b@example.test",
    "a＠example.test",
    "a@example.test\nBcc: other@example.test",
  ])
    assert.throws(() => normalizeEmail(v));
});
test("unconfirmed and unqualified are excluded; nothing silently fills", () => {
  const result = optimize(
    input([emp(1, { fixed: {} }), emp(2, { workRoles: ["bar"] })], [shift(1)]),
  );
  assert.equal(result.assignments.length, 0);
  assert.equal(result.unfilled[0].reason, "NO_ELIGIBLE_EMPLOYEE");
});
test("from/until, approved leave, inactive, wrong company and required skill", () => {
  const result = optimize(
    input(
      [
        emp(1, { availability: { [base]: { type: "FROM", time: "12:00" } } }),
        emp(2, { availability: { [base]: { type: "UNTIL", time: "14:00" } } }),
        emp(3, {
          leaves: [
            {
              start: Date.parse(base + "T09:00:00Z"),
              end: Date.parse(base + "T20:00:00Z"),
            },
          ],
        }),
        emp(4, { active: false }),
        emp(5, { companyId: 2 }),
        emp(6, { skills: [] }),
        emp(7),
      ],
      [shift(1, { requiredSkills: ["sluiten"] })],
    ),
  );
  assert.deepEqual(
    result.assignments.map((a) => a.userId),
    [7],
  );
});
test("global search recovers from greedy preference; scarce roles and day constraints", () => {
  const employees = [
      emp(1, { workRoles: ["bediening", "bar"], targetWeeklyMinutes: 360 }),
      emp(2, { workRoles: ["bediening"], targetWeeklyMinutes: 360 }),
    ],
    needs = [shift(1), shift(2, { role: "bar", start: "11:00", end: "17:00" })];
  const result = optimize(input(employees, needs));
  assert.equal(result.assignments.length, 2);
  assert.equal(result.assignments.find((a) => a.shiftId === 2)?.userId, 1);
  assert.deepEqual(
    validateSchedule(input(employees, needs), result.assignments),
    [],
  );
});
test("true global alternative across days and weekly caps", () => {
  const employees = [
    emp(1, {
      maxWeeklyMinutes: 360,
      targetWeeklyMinutes: 360,
      preferredRole: "bediening",
    }),
    emp(2, {
      maxWeeklyMinutes: 360,
      targetWeeklyMinutes: 360,
      workRoles: ["bediening"],
    }),
    emp(3, {
      maxWeeklyMinutes: 360,
      targetWeeklyMinutes: 360,
      workRoles: ["bar"],
    }),
  ];
  const shifts = [
    shift(1, { date: days[0] }),
    shift(2, { date: days[1], role: "bar" }),
    shift(3, { date: days[2], role: "bar", requiredSkills: ["sluiten"] }),
  ];
  const result = optimize(input(employees, shifts), 10000);
  assert.equal(result.assignments.length, 3);
  assert.equal(result.status, "optimal");
  assert.deepEqual(
    validateSchedule(input(employees, shifts), result.assignments),
    [],
  );
});
test("overnight must also be available on next day", () => {
  const e = emp(1, { fixed: { 1: { type: "ALL_DAY", time: null } } });
  assert.equal(
    optimize(
      input([e], [shift(1, { start: "23:30", end: "01:00", breakMinutes: 0 })]),
    ).assignments.length,
    0,
  );
});
test("previous week rest and overlap, immutable locks, idempotent fill", () => {
  const e = emp(1),
    needs = [
      shift(1, {
        date: "2026-12-20",
        start: "22:00",
        end: "04:00",
        editable: false,
      }),
      shift(2, { start: "10:00", end: "16:00" }),
      shift(3, { date: days[1], start: "10:00", end: "16:00" }),
    ],
    old = [{ shiftId: 1, userId: 1, locked: true }];
  const i = input([e], needs, old);
  const result = optimize(i);
  assert.deepEqual(
    result.assignments.map((x) => x.shiftId),
    [3],
  );
  const filled = { ...i, existing: [...old, ...result.assignments] };
  assert.equal(optimize(filled).assignments.length, 0);
  assert.equal(
    validateSchedule(i, []).some((v) => v.code === "PRESERVE_EXISTING"),
    true,
  );
});
test("one per day, weekly limit, and multiple places", () => {
  const i = input(
    [
      emp(1, { maxWeeklyMinutes: 360, targetWeeklyMinutes: 360 }),
      emp(2, { maxWeeklyMinutes: 360, targetWeeklyMinutes: 360 }),
    ],
    [shift(1, { requiredCount: 2 }), shift(2, { date: days[1] })],
  );
  const result = optimize(i);
  assert.equal(result.assignments.length, 2);
  assert.equal(
    result.unfilled.reduce((s, n) => s + n.open, 0),
    1,
  );
  assert.deepEqual(validateSchedule(i, result.assignments), []);
  assert.ok(
    validateSchedule(i, result.assignments, { requireCoverage: true }).some(
      (v) => v.code === "UNCOVERED",
    ),
  );
});
test("independent validator rejects invalid pre-existing plans and duplicate overlaps", () => {
  const i = input([emp(1)], [shift(1), shift(2)]);
  const p = [
    { shiftId: 1, userId: 1, locked: false },
    { shiftId: 2, userId: 1, locked: true },
  ];
  assert.ok(validateSchedule(i, p).some((v) => v.code === "OVERLAP"));
  assert.equal(optimize({ ...i, existing: p }).status, "invalid-existing");
});
test("bounded search is reproducible with 12 workers across a week; best-found safe", () => {
  const employees = Array.from({ length: 12 }, (_, i) =>
      emp(i + 1, {
        workRoles: i % 3 === 0 ? ["bar", "bediening"] : ["bediening"],
      }),
    ),
    needs = days.flatMap((date, i) => [
      shift(i * 2 + 1, { date, requiredCount: 3 }),
      shift(i * 2 + 2, { date, role: "bar" }),
    ]);
  const i = input(employees, needs);
  const a = optimize(i, 2500),
    b = optimize(i, 2500);
  assert.deepEqual(a, b);
  assert.equal(a.assignments.length, 28);
  assert.deepEqual(validateSchedule(i, a.assignments), []);
  assert.equal(a.status, "best-found");
});
test("team coverage: learner cannot be scheduled alone, mentor capacity is enforced", () => {
  const s = shift(1, { requiredCount: 3, mentorCapacity: 1, minLeaders: 1 });
  const workers = [
    emp(1, { requiresMentor: true }),
    emp(2, { requiresMentor: true }),
    emp(3, { isMentor: true, isShiftleader: true }),
  ];
  const i = input(workers, [s]);
  const result = optimize(i);
  assert.equal(result.assignments.length, 2);
  assert.ok(result.assignments.some((a) => a.userId === 3));
  assert.deepEqual(validateSchedule(i, result.assignments), []);
  assert.ok(
    validateSchedule(i, [{ shiftId: 1, userId: 1, locked: false }]).some(
      (v) => v.code === "MENTOR_COVERAGE",
    ),
  );
  assert.equal(
    optimize(input([emp(1, { requiresMentor: true })], [shift(1)])).assignments
      .length,
    0,
  );
});
test("leader coverage is preferred and independently required at publication", () => {
  const i = input(
    [emp(1), emp(2, { isShiftleader: true })],
    [shift(1, { requiredCount: 1, minLeaders: 1 })],
  );
  assert.equal(optimize(i).assignments[0].userId, 2);
  const missing = [{ shiftId: 1, userId: 1, locked: false }];
  assert.deepEqual(validateSchedule(i, missing), []);
  assert.ok(
    validateSchedule(i, missing, { requireCoverage: true }).some(
      (v) => v.code === "SHIFTLEADER_COVERAGE",
    ),
  );
});
