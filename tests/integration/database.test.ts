import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import prisma from "../../src/lib/db";
import { assertTestDb } from "../../scripts/test-db-guard";
import { makeFixture } from "../../scripts/fixtures";
import { invitedEmailAdapter } from "../../src/lib/auth-adapter";
import {
  submitAvailability,
  ownedAvailability,
  copyAvailability,
} from "../../src/lib/availability-service";
import {
  requestReview,
  recalculateWeek,
  undoRecalculation,
} from "../../src/lib/roster-review";
import {
  readAvailabilityFile,
  importAvailability,
} from "../../src/lib/availability-import";
import { leaveRequest, swapRequest } from "../../src/lib/requests";
import { autoFillWeek, publishWeek, createShift } from "../../src/lib/rules";
import { saveProfile } from "../../src/lib/profile-service";
import {
  addDays,
  getCurrentIsoWeek,
  formatIsoWeek,
  weekDates,
} from "../../src/lib/isoWeek";
assertTestDb();
let f: Awaited<ReturnType<typeof makeFixture>>,
  other: Awaited<ReturnType<typeof makeFixture>>;
before(async () => {
  f = await makeFixture(prisma);
  other = await makeFixture(prisma);
});
after(async () => prisma.$disconnect());
const rejects = (p: Promise<unknown>, status: number) =>
  assert.rejects(
    p,
    (e: unknown) =>
      typeof e === "object" &&
      e !== null &&
      "status" in e &&
      e.status === status,
  );
test("invited auth adapter converts integer IDs, single-use token, session revoked on inactivity", async () => {
  const a = invitedEmailAdapter(prisma);
  const u = await a.getUserByEmail!(f.admin.email);
  assert.equal(u?.id, String(f.admin.id));
  assert.equal(await a.getUserByEmail!("unknown@example.test"), null);
  await assert.rejects(
    a.createUser!({
      email: "unknown@example.test",
      emailVerified: null,
    }) as Promise<unknown>,
  );
  const s = await a.createSession!({
    sessionToken: `test-${f.admin.id}`,
    userId: String(f.admin.id),
    expires: new Date(Date.now() + 3600000),
  });
  assert.equal(
    (await a.getSessionAndUser!(s.sessionToken))?.user.id,
    String(f.admin.id),
  );
  const token = {
    identifier: f.admin.email,
    token: `test-token-${f.admin.id}`,
    expires: new Date(Date.now() + 10000),
  };
  await a.createVerificationToken!(token);
  assert.ok(
    await a.useVerificationToken!({
      identifier: token.identifier,
      token: token.token,
    }),
  );
  assert.equal(
    await a.useVerificationToken!({
      identifier: token.identifier,
      token: token.token,
    }),
    null,
  );
  await prisma.user.update({
    where: { id: f.admin.id },
    data: { active: false },
  });
  assert.equal(await a.getSessionAndUser!(s.sessionToken), null);
  await prisma.user.update({
    where: { id: f.admin.id },
    data: { active: true },
  });
});
test("ownership, company scoping, validation and atomic availability save", async () => {
  await rejects(ownedAvailability(f.team[1], f.availability.id), 404);
  await rejects(ownedAvailability(other.team[0], f.availability.id), 404);
  assert.equal(
    (await ownedAvailability(f.team[0], f.availability.id)).submittedAt,
    null,
  );
  const entries = weekDates(2026, 52).map((date) => ({
    date,
    type: "ALL_DAY",
    time: null,
  }));
  await submitAvailability(f.team[0], f.availability.id, entries);
  assert.equal(
    (await ownedAvailability(f.team[0], f.availability.id)).items.length,
    7,
  );
  await rejects(
    submitAvailability(f.team[0], f.availability.id, entries.slice(0, -1)),
    400,
  );
  assert.equal(
    (await ownedAvailability(f.team[0], f.availability.id)).items.length,
    7,
  );
  const next = await prisma.availabilityWeek.create({
    data: { userId: f.team[0].id, weekId: f.next.id },
  });
  const copied = await copyAvailability(f.team[0], next.id);
  assert.equal(copied.entries[0].date, weekDates(2026, 53)[0]);
  assert.equal((await ownedAvailability(f.team[0], next.id)).submittedAt, null);
});
test("manager/employee permissions, foreign tenant rejection; invalid shift input", async () => {
  await rejects(autoFillWeek(f.team[0], f.week.id), 403);
  await rejects(autoFillWeek(other.manager, f.week.id), 404);
  await rejects(publishWeek(f.manager, "2026-W52"), 403);
  await rejects(
    createShift(f.manager, f.week.id, {
      date: "2026-12-01",
      role: "bar",
      start: "12:00",
      end: "18:00",
      requiredCount: 1,
      breakMinutes: 0,
    }),
    400,
  );
  await rejects(saveProfile(f.manager, f.team[0].id, {}), 403);
});
test("concurrent fill is atomic, respects seeded data, idempotent and publishes only valid full coverage", async () => {
  const before = await publishWeek(f.admin, "2026-W52");
  assert.equal(before.ok, false);
  const [a, b] = await Promise.all([
    autoFillWeek(f.manager, f.week.id),
    autoFillWeek(f.manager, f.week.id),
  ]);
  assert.equal(a.created + b.created, 21);
  assert.equal((await autoFillWeek(f.manager, f.week.id)).created, 0);
  const assigned = await prisma.assignment.findMany({
    where: { shift: { weekId: f.week.id } },
    include: { shift: true, user: true },
  });
  assert.equal(assigned.length, 21);
  for (const x of assigned) assert.ok(x.user.workRoles.includes(x.shift.role));
  assert.equal(
    new Set(assigned.map((x) => `${x.userId}-${x.shift.date.toISOString()}`))
      .size,
    21,
  );
  await rejects(publishWeek(f.admin, "2026-W52"), 409);
  assert.equal((await requestReview(f.manager, f.week.id)).ok, true);
  assert.equal((await publishWeek(f.admin, "2026-W52")).ok, true);
  assert.equal(
    await prisma.rosterRevision.count({ where: { weekId: f.week.id } }),
    1,
  );
  assert.equal(
    await prisma.shift.count({
      where: { weekId: f.week.id, status: "PUBLISHED" },
    }),
    14,
  );
  await rejects(autoFillWeek(f.manager, f.week.id), 423);
  await rejects(
    submitAvailability(
      f.team[0],
      f.availability.id,
      weekDates(2026, 52).map((date) => ({ date, type: "NONE", time: null })),
    ),
    423,
  );
});
test("beheer kan een uitgenodigd account met onafhankelijk werkprofiel aanmaken; geen toegang tot andere onderneming", async () => {
  const email = `invite-${f.admin.id}@example.test`;
  const profile = {
    name: "Fictieve uitnodiging",
    email,
    active: true,
    planningEnabled: true,
    workRoles: ["runner"],
    skills: ["openen"],
    contractStart: "2026-01-01",
    contractEnd: null,
    targetWeeklyMinutes: 600,
    maxWeeklyMinutes: 1200,
    maxDailyMinutes: 480,
    minRestMinutes: 660,
    fixed: [{ weekday: 1, type: "FROM", time: "10:00" }],
  };
  const a = await saveProfile(f.admin, null, profile);
  const saved = await prisma.user.findUniqueOrThrow({
    where: { id: a.id },
    include: { fixedAvailability: true },
  });
  assert.equal(saved.role, "EMPLOYEE");
  assert.deepEqual(saved.workRoles, ["runner"]);
  assert.equal(saved.fixedAvailability.length, 1);
  await rejects(saveProfile(other.admin, saved.id, profile), 404);
  await rejects(
    saveProfile(f.admin, saved.id, { ...profile, targetWeeklyMinutes: 1400 }),
    400,
  );
});
import { editRoster } from "../../src/lib/roster-editor";
import { saveWeekTemplate, applyTemplate } from "../../src/lib/templates";
test("editor enforces role, individual and team rules and preserves locked assignments", async () => {
  const fixture = await makeFixture(prisma);
  const { manager, admin, team, next } = fixture;
  await prisma.user.update({
    where: { id: manager.id },
    data: { isMentor: true, isShiftleader: true },
  });
  await prisma.user.update({
    where: { id: team[0].id },
    data: { requiresMentor: true },
  });
  const d = {
    date: weekDates(2026, 53)[0],
    role: "bediening",
    start: "10:00",
    end: "16:00",
    requiredCount: 2,
    breakMinutes: 30,
    minLeaders: 1,
    mentorCapacity: 1,
  };
  const s = await createShift(manager, next.id, d);
  const act = (action: string, userId: number) =>
    editRoster(manager, next.id, { action, shiftId: s.id, userId });
  await rejects(
    editRoster(team[0], next.id, {
      action: "assign",
      shiftId: s.id,
      userId: team[0].id,
    }),
    403,
  );
  await rejects(
    editRoster(other.manager, next.id, {
      action: "assign",
      shiftId: s.id,
      userId: team[0].id,
    }),
    404,
  );
  await rejects(act("assign", team[0].id), 409);
  await act("assign", manager.id);
  await act("assign", team[0].id);
  await rejects(act("remove", manager.id), 409);
  await act("lock", team[0].id);
  await rejects(act("remove", team[0].id), 423);
  await rejects(
    editRoster(manager, next.id, { action: "delete", shiftId: s.id }),
    409,
  );
  await act("unlock", team[0].id);
  await act("remove", team[0].id);
  await act("remove", manager.id);
  await editRoster(manager, next.id, {
    action: "update",
    shiftId: s.id,
    demand: { ...d, requiredCount: 3 },
  });
  assert.equal(
    (await prisma.shift.findUniqueOrThrow({ where: { id: s.id } }))
      .requiredCount,
    3,
  );
  await editRoster(manager, next.id, { action: "delete", shiftId: s.id });
  assert.equal(await prisma.shift.findUnique({ where: { id: s.id } }), null);
});
test("template previews are non-destructive, stale previews rejected, append idempotent and assigned days protected", async () => {
  const x = await makeFixture(prisma);
  const template = await saveWeekTemplate(x.admin, x.week.id, "Weekvoorbeeld");
  await rejects(saveWeekTemplate(x.manager, x.week.id, "Geen toegang"), 403);
  const dates = [weekDates(2026, 53)[0]],
    opts = { templateId: template.id, dates, mode: "append" };
  const p = await applyTemplate(x.manager, x.next.id, opts);
  assert.equal(p.add.length, 2);
  assert.equal(await prisma.shift.count({ where: { weekId: x.next.id } }), 0);
  await rejects(applyTemplate(other.manager, x.next.id, opts), 404);
  await applyTemplate(x.manager, x.next.id, { ...opts, token: p.token }, true);
  assert.equal(await prisma.shift.count({ where: { weekId: x.next.id } }), 2);
  await rejects(
    applyTemplate(x.manager, x.next.id, { ...opts, token: p.token }, true),
    409,
  );
  const again = await applyTemplate(x.manager, x.next.id, opts);
  assert.equal(again.add.length, 0);
  assert.equal(again.skipped, 2);
  const s = await prisma.shift.findFirstOrThrow({
    where: { weekId: x.next.id, role: "bediening" },
  });
  await editRoster(x.manager, x.next.id, {
    action: "assign",
    shiftId: s.id,
    userId: x.manager.id,
  });
  const replace = await applyTemplate(x.manager, x.next.id, {
    ...opts,
    mode: "replace",
  });
  assert.equal(replace.blocked, true);
  await rejects(
    applyTemplate(
      x.manager,
      x.next.id,
      { ...opts, mode: "replace", token: replace.token },
      true,
    ),
    409,
  );
  assert.equal(await prisma.assignment.count({ where: { shiftId: s.id } }), 1);
});
test("availability import preview, complete weeks and safe overwrite; tenant and role boundaries", async () => {
  const x = await makeFixture(prisma);
  const csv = (email: string, type = "ALL_DAY", count = 7) =>
    readAvailabilityFile(
      "test.csv",
      Buffer.from(
        "medewerker,datum,beschikbaarheid,tijd\n" +
          weekDates(2026, 52)
            .slice(0, count)
            .map((d) => `${email},${d},${type},`)
            .join("\n"),
      ),
    );
  const p = await csv(x.team[0].email);
  await rejects(importAvailability(x.team[0], x.week.id, p), 403);
  await rejects(importAvailability(other.manager, x.week.id, p), 404);
  assert.ok(
    (
      await importAvailability(
        x.manager,
        x.week.id,
        await csv(other.team[0].email),
      )
    ).errors.length,
  );
  assert.ok(
    (
      await importAvailability(
        x.manager,
        x.week.id,
        await csv(x.team[0].email, "ALL_DAY", 6),
      )
    ).errors.length,
  );
  const pre = await importAvailability(x.manager, x.week.id, p);
  assert.equal(pre.errors.length, 0);
  assert.equal(pre.people.length, 1);
  assert.equal(pre.requiresOverwrite, false);
  assert.equal(
    await prisma.availabilityItem.count({
      where: { weekAvailId: x.availability.id },
    }),
    0,
  );
  await importAvailability(x.manager, x.week.id, p, pre.token);
  const changed = await csv(x.team[0].email, "NONE");
  const overw = await importAvailability(x.manager, x.week.id, changed);
  assert.equal(overw.requiresOverwrite, true);
  await rejects(
    importAvailability(x.manager, x.week.id, changed, overw.token),
    409,
  );
  await rejects(
    importAvailability(x.manager, x.week.id, changed, pre.token, true),
    409,
  );
  await importAvailability(x.manager, x.week.id, changed, overw.token, true);
  assert.equal(
    await prisma.availabilityItem.count({
      where: { weekAvailId: x.availability.id, type: "NONE" },
    }),
    7,
  );
});
test("recalculation preview preserves manual/locked, rejects stale, applies only auto changes and invalidates review", async () => {
  const x = await makeFixture(prisma),
    d = weekDates(2026, 53)[0];
  const s = await createShift(x.manager, x.next.id, {
    date: d,
    role: "bediening",
    start: "10:00",
    end: "16:00",
    requiredCount: 3,
    breakMinutes: 30,
  });
  await editRoster(x.manager, x.next.id, {
    action: "assign",
    shiftId: s.id,
    userId: x.team[0].id,
  });
  await prisma.assignment.createMany({
    data: [
      { shiftId: s.id, userId: x.team[1].id, source: "auto", locked: true },
      { shiftId: s.id, userId: x.team[2].id, source: "auto", locked: false },
    ],
  });
  assert.equal((await requestReview(x.manager, x.next.id)).ok, true);
  const p = await recalculateWeek(x.manager, x.next.id);
  assert.equal(p.protected, 2);
  const a = await prisma.assignment.findFirstOrThrow({
    where: { shiftId: s.id, userId: x.team[2].id },
  });
  await prisma.fixedAvailability.update({
    where: { userId_weekday: { userId: x.team[2].id, weekday: 1 } },
    data: { type: "NONE" },
  });
  await rejects(recalculateWeek(x.manager, x.next.id, p.token), 409);
  const next = await recalculateWeek(x.manager, x.next.id);
  assert.equal(next.blocked, false);
  assert.equal(next.remove.length, 1);
  assert.equal(next.add.length, 1);
  assert.ok(await prisma.assignment.findUnique({ where: { id: a.id } }));
  await recalculateWeek(x.manager, x.next.id, next.token);
  assert.equal(
    await prisma.assignment.findUnique({ where: { id: a.id } }),
    null,
  );
  assert.equal(
    await prisma.assignment.count({
      where: {
        shiftId: s.id,
        OR: [
          { userId: x.team[0].id, source: "manual" },
          { userId: x.team[1].id, locked: true },
        ],
      },
    }),
    2,
  );
  await rejects(publishWeek(x.admin, "2026-W53"), 409);
  await requestReview(x.manager, x.next.id);
  assert.equal((await publishWeek(x.admin, "2026-W53")).ok, true);
});
// Request workflows are time-sensitive: test a truly future week even when CI is rerun next year.
async function futureWeek(companyId: number) {
  const { isoYear, isoWeek } = getCurrentIsoWeek(addDays(new Date(), 28));
  const key = { companyId, isoYear, isoWeek };
  return prisma.week.upsert({
    where: { companyId_isoYear_isoWeek: key },
    create: key,
    update: {},
  });
}
test("leave request is scoped, prohibits self-approval and protects existing shifts", async () => {
  const x = await makeFixture(prisma);
  const week = await futureWeek(x.company.id);
  const date = weekDates(week.isoYear, week.isoWeek)[0];
  await leaveRequest(x.team[0], { action: "create", start: date, end: date });
  const l = await prisma.leave.findFirstOrThrow({
    where: { userId: x.team[0].id },
  });
  await rejects(
    leaveRequest(other.manager, { action: "approve", id: l.id }),
    404,
  );
  await rejects(leaveRequest(x.team[0], { action: "approve", id: l.id }), 403);
  const s = await createShift(x.manager, week.id, {
    date,
    role: "bediening",
    start: "10:00",
    end: "16:00",
    requiredCount: 1,
    breakMinutes: 30,
  });
  await editRoster(x.manager, week.id, {
    action: "assign",
    shiftId: s.id,
    userId: x.team[0].id,
  });
  await rejects(leaveRequest(x.manager, { action: "approve", id: l.id }), 409);
  await editRoster(x.manager, week.id, {
    action: "remove",
    shiftId: s.id,
    userId: x.team[0].id,
  });
  await leaveRequest(x.manager, { action: "approve", id: l.id });
  assert.equal(
    (await prisma.leave.findUniqueOrThrow({ where: { id: l.id } })).status,
    "APPROVED",
  );
  await rejects(
    editRoster(x.manager, week.id, {
      action: "assign",
      shiftId: s.id,
      userId: x.team[0].id,
    }),
    409,
  );
});
test("mutually accepted published swap is validated, versioned and tenant-scoped", async () => {
  const x = await makeFixture(prisma),
    week = await futureWeek(x.company.id),
    dates = weekDates(week.isoYear, week.isoWeek);
  const demand = {
    role: "bediening",
    start: "10:00",
    end: "16:00",
    requiredCount: 1,
    breakMinutes: 30,
  };
  const a = await createShift(x.manager, week.id, {
      ...demand,
      date: dates[0],
    }),
    b = await createShift(x.manager, week.id, { ...demand, date: dates[2] });
  await editRoster(x.manager, week.id, {
    action: "assign",
    shiftId: a.id,
    userId: x.team[0].id,
  });
  await editRoster(x.manager, week.id, {
    action: "assign",
    shiftId: b.id,
    userId: x.team[1].id,
  });
  await requestReview(x.manager, week.id);
  assert.equal(
    (await publishWeek(x.admin, formatIsoWeek(week.isoYear, week.isoWeek))).ok,
    true,
  );
  const aa = await prisma.assignment.findFirstOrThrow({
      where: { shiftId: a.id },
    }),
    bb = await prisma.assignment.findFirstOrThrow({ where: { shiftId: b.id } });
  await swapRequest(x.team[0], {
    action: "create",
    assignmentId: aa.id,
    colleagueId: x.team[1].id,
  });
  const r = await prisma.swapRequest.findFirstOrThrow({
    where: { companyId: x.company.id },
  });
  await rejects(
    swapRequest(other.manager, { action: "approve", id: r.id }),
    404,
  );
  await swapRequest(x.team[1], {
    action: "offer",
    id: r.id,
    assignmentId: bb.id,
  });
  await rejects(swapRequest(x.manager, { action: "approve", id: r.id }), 403);
  await swapRequest(x.team[0], { action: "accept", id: r.id });
  await rejects(swapRequest(x.team[0], { action: "approve", id: r.id }), 403);
  await swapRequest(x.manager, { action: "approve", id: r.id });
  assert.equal(
    (await prisma.assignment.findUniqueOrThrow({ where: { id: aa.id } }))
      .userId,
    x.team[1].id,
  );
  assert.equal(
    (await prisma.assignment.findUniqueOrThrow({ where: { id: bb.id } }))
      .userId,
    x.team[0].id,
  );
  assert.equal(
    await prisma.rosterRevision.count({ where: { weekId: week.id } }),
    2,
  );
  assert.equal(
    (await prisma.swapRequest.findUniqueOrThrow({ where: { id: r.id } }))
      .status,
    "APPROVED",
  );
});

test("one-step undo restores a valid previous automatic roster, never manual or stale changes", async () => {
  const x = await makeFixture(prisma);
  const shift = await createShift(x.manager, x.next.id, {
    date: weekDates(2026, 53)[0],
    role: "bediening",
    start: "10:00",
    end: "16:00",
    requiredCount: 1,
    breakMinutes: 30,
  });
  const old = x.team[10];
  // Give one employee a role preference so the old, still valid placement is not optimal.
  await prisma.shiftPreference.create({
    data: { userId: x.team[0].id, preferred: "bediening" },
  });
  await prisma.assignment.create({
    data: { shiftId: shift.id, userId: old.id, source: "auto" },
  });
  const p = await recalculateWeek(x.manager, x.next.id);
  assert.equal(p.remove.length, 1);
  assert.equal(p.add.length, 1);
  await recalculateWeek(x.manager, x.next.id, p.token);
  await undoRecalculation(x.manager, x.next.id);
  assert.equal(
    (await prisma.assignment.findFirstOrThrow({ where: { shiftId: shift.id } }))
      .userId,
    old.id,
  );
  await rejects(undoRecalculation(x.manager, x.next.id), 409);
  const p2 = await recalculateWeek(x.manager, x.next.id);
  await recalculateWeek(x.manager, x.next.id, p2.token);
  await prisma.user.update({
    where: { id: old.id },
    data: { targetWeeklyMinutes: 600 },
  });
  await rejects(undoRecalculation(x.manager, x.next.id), 409);
});
