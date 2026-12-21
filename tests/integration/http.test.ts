import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import prisma from "../../src/lib/db";
import { assertTestDb } from "../../scripts/test-db-guard";
import { weekDates } from "../../src/lib/isoWeek";
import { makeFixture } from "../../scripts/fixtures";
assertTestDb();
const base = "http://127.0.0.1:3100";
// Captive, loopback-only SMTP sink. No external message is ever sent by this test.
function mailSink() {
  const messages: string[] = [];
  const server = createServer((socket) => {
    socket.write("220 test.local ESMTP\r\n");
    let buffer = "",
      data = false,
      content = "";
    socket.on("data", (chunk) => {
      buffer += String(chunk);
      let n;
      while ((n = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, n);
        buffer = buffer.slice(n + 2);
        if (data) {
          if (line === ".") {
            messages.push(content);
            content = "";
            data = false;
            socket.write("250 queued\r\n");
          } else content += line + "\r\n";
          continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO") || upper.startsWith("HELO"))
          socket.write("250 test.local\r\n");
        else if (
          upper.startsWith("MAIL FROM:") ||
          upper.startsWith("RCPT TO:") ||
          upper === "RSET" ||
          upper === "NOOP"
        )
          socket.write("250 OK\r\n");
        else if (upper === "DATA") {
          data = true;
          socket.write("354 End data with <CRLF>.<CRLF>\r\n");
        } else if (upper === "QUIT") socket.end("221 Bye\r\n");
        else socket.write("502 unsupported\r\n");
      }
    });
  });
  return { server, messages };
}
function cookieJar() {
  const jar = new Map<string, string>();
  return {
    header: () => [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
    add: (r: Response) => {
      for (const value of r.headers.getSetCookie()) {
        const pair = value.split(";")[0];
        const at = pair.indexOf("=");
        jar.set(pair.slice(0, at), pair.slice(at + 1));
      }
    },
  };
}
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
test("real HTTP: email magic link, session, employee-only access, origin guard", async () => {
  const f = await makeFixture(prisma),
    sink = mailSink();
  await new Promise<void>((resolve, reject) => {
    sink.server.once("error", reject);
    sink.server.listen(25251, "127.0.0.1", resolve);
  });
  const child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "3100",
    ],
    {
      env: {
        ...process.env,
        NEXTAUTH_URL: base,
        NEXTAUTH_SECRET: "test-only-http-secret-not-production",
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: "25251",
        SMTP_USER: "",
        SMTP_PASS: "",
        EMAIL_FROM: "test@example.test",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let log = "";
  child.stdout.on("data", (c) => (log += c));
  child.stderr.on("data", (c) => (log += c));
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const r = await fetch(base + "/login");
        if (r.ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(200);
    }
    assert.ok(ready, log);
    const jar = cookieJar();
    const csrf = await fetch(base + "/api/auth/csrf");
    jar.add(csrf);
    const { csrfToken } = await csrf.json();
    assert.ok(csrfToken);
    const sign = await fetch(base + "/api/auth/signin/email", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: jar.header(),
        origin: base,
      },
      body: new URLSearchParams({
        email: f.team[0].email,
        csrfToken,
        callbackUrl: base + "/",
        json: "true",
      }),
      redirect: "manual",
    });
    jar.add(sign);
    assert.ok(sign.status < 400, `Sign-in response ${sign.status}`);
    for (let i = 0; i < 30 && !sink.messages.length; i++) await delay(100);
    assert.equal(sink.messages.length, 1, log);
    const decoded = sink.messages[0]
      .replace(/=\r\n/g, "")
      .replace(/=3D/g, "=")
      .replace(/&amp;/g, "&");
    const url = decoded.match(
      /http:\/\/127\.0\.0\.1:3100\/api\/auth\/callback\/email\?[^\s"<>]+/,
    )?.[0];
    assert.ok(url, "Magic link not captured");
    const callback = await fetch(url, {
      headers: { cookie: jar.header() },
      redirect: "manual",
    });
    jar.add(callback);
    assert.equal(callback.status, 302, log);
    const session = await fetch(base + "/api/auth/session", {
      headers: { cookie: jar.header() },
    });
    const j = await session.json();
    assert.equal(j.user?.email, f.team[0].email, log);
    const dashboard = await fetch(base + "/", {
      headers: { cookie: jar.header() },
    });
    assert.equal(dashboard.status, 200);
    assert.ok((await dashboard.text()).includes("Testmedewerker"));
    const page = await fetch(base + "/roster/2026-W52", {
      headers: { cookie: jar.header() },
    });
    assert.ok((await page.text()).includes("nog geen gepubliceerd rooster"));
    const prevented = await fetch(
      base + `/api/roster/auto-fill?weekId=${f.week.id}`,
      { method: "POST", headers: { cookie: jar.header(), origin: base } },
    );
    assert.equal(prevented.status, 403);
    const cross = await fetch(base + `/api/availability/${f.availability.id}`, {
      method: "PUT",
      headers: {
        cookie: jar.header(),
        origin: "http://evil.example.test",
        "content-type": "application/json",
      },
      body: "{}",
    });
    assert.equal(cross.status, 403);
    const anon = await fetch(base + `/api/availability/${f.availability.id}`);
    assert.equal(anon.status, 401);
    const managerToken = `manager-smoke-${f.manager.id}`;
    await prisma.session.create({
      data: {
        sessionToken: managerToken,
        userId: f.manager.id,
        expires: new Date(Date.now() + 3600000),
      },
    });
    const managerCookie = `next-auth.session-token=${managerToken}`;
    const plannerPage = await fetch(base + "/roster/2026-W52", {
      headers: { cookie: managerCookie },
    });
    const plannerHtml = await plannerPage.text();
    assert.equal(plannerPage.status, 200, log);
    assert.ok(
      plannerHtml.includes("Medewerkersplanning") &&
        plannerHtml.includes("Weektemplates") &&
        plannerHtml.includes("Diensten en bezetting") &&
        plannerHtml.includes("Beschikbaarheid importeren") &&
        plannerHtml.includes("Gecontroleerd herberekenen"),
    );
    const csv =
      "medewerker,datum,beschikbaarheid,tijd\n" +
      weekDates(2026, 52)
        .map((d) => `${f.team[0].email},${d},ALL_DAY,`)
        .join("\n");
    const form = (action: string, token?: string) => {
      const body = new FormData();
      body.set("file", new File([csv], "test.csv", { type: "text/csv" }));
      body.set("action", action);
      if (token) body.set("token", token);
      return body;
    };
    const importPath =
      base + `/api/roster/availability-import?weekId=${f.week.id}`;
    const upload = (cookie: string, action: string, token?: string) =>
      fetch(importPath, {
        method: "POST",
        headers: { cookie, origin: base },
        body: form(action, token),
      });
    assert.equal((await upload(jar.header(), "preview")).status, 403);
    const preview = await upload(managerCookie, "preview");
    assert.equal(preview.status, 200, log);
    const previewJson = await preview.json();
    assert.deepEqual(previewJson.errors, []);
    assert.equal(previewJson.people.length, 1);
    assert.equal(
      await prisma.availabilityItem.count({
        where: { weekAvailId: f.availability.id },
      }),
      0,
    );
    const applied = await upload(managerCookie, "apply", previewJson.token);
    assert.equal(applied.status, 200, log);
    assert.equal(
      await prisma.availabilityItem.count({
        where: { weekAvailId: f.availability.id },
      }),
      7,
    );
    const reqPage = await fetch(base + "/requests", {
      headers: { cookie: jar.header() },
    });
    assert.equal(reqPage.status, 200);
    assert.ok((await reqPage.text()).includes("Verlof aanvragen"));
    const shift = await prisma.shift.findFirstOrThrow({
      where: { weekId: f.week.id, role: "bediening" },
    });
    const editorPath = base + `/api/roster/editor?weekId=${f.week.id}`;
    const editBody = JSON.stringify({
      action: "assign",
      shiftId: shift.id,
      userId: f.manager.id,
    });
    const employeeEdit = await fetch(editorPath, {
      method: "POST",
      headers: {
        cookie: jar.header(),
        origin: base,
        "content-type": "application/json",
      },
      body: editBody,
    });
    assert.equal(employeeEdit.status, 403);
    const managerEdit = await fetch(editorPath, {
      method: "POST",
      headers: {
        cookie: managerCookie,
        origin: base,
        "content-type": "application/json",
      },
      body: editBody,
    });
    assert.equal(managerEdit.status, 200, log);
    assert.ok(
      await prisma.assignment.findUnique({
        where: { shiftId_userId: { shiftId: shift.id, userId: f.manager.id } },
      }),
    );
  } finally {
    child.kill();
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null) resolve();
      else child.once("exit", () => resolve());
    });
    await new Promise<void>((resolve) => sink.server.close(() => resolve()));
    await prisma.$disconnect();
  }
});
