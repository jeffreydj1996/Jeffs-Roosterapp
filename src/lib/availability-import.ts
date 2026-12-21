import { parse } from "csv-parse/sync";
import { readSheet } from "read-excel-file/node";
import { fromBuffer } from "yauzl";
import { parseEntries, type AvailabilityEntry } from "./availability";
import { dateKey, parseDate } from "./isoWeek";
import { ApiError, mutateCompany } from "./transaction";
import { canPlan, type Actor } from "./access";
import { draftWeek } from "./roster-editor";
import { createHash } from "node:crypto";

export const MAX_IMPORT_BYTES = 1_000_000;
const MAX_ROWS = 700;
const maxInflated = 8_000_000;
// Bound the archive before handing it to the spreadsheet reader. Do not retain files.
async function inspectArchive(buffer: Buffer) {
  await new Promise<void>((resolve, reject) => {
    fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true },
      (error, zip) => {
        if (error || !zip) return reject(new Error("Ongeldig Excel-bestand"));
        let count = 0,
          total = 0;
        const names = new Set<string>();
        const fail = () => {
          zip.close();
          reject(new Error("Excel-bestand is te groot of ongeldig"));
        };
        zip.on("error", fail);
        zip.on("end", resolve);
        zip.on("entry", (entry) => {
          if (
            ++count > 100 ||
            entry.uncompressedSize > maxInflated ||
            total + entry.uncompressedSize > maxInflated ||
            entry.generalPurposeBitFlag & 1
          )
            return fail();
          if (names.has(entry.fileName)) return fail();
          names.add(entry.fileName);
          total += entry.uncompressedSize;
          if (entry.fileName.endsWith("/")) return zip.readEntry();
          zip.openReadStream(entry, (err, stream) => {
            if (err || !stream) return fail();
            let size = 0;
            const chunks: Buffer[] = [];
            stream.on("error", fail);
            stream.on("data", (chunk: Buffer) => {
              size += chunk.length;
              if (size > entry.uncompressedSize || size > maxInflated) {
                stream.destroy();
                fail();
              } else if (entry.fileName.endsWith(".xml")) chunks.push(chunk);
            });
            stream.on("end", () => {
              const xml = Buffer.concat(chunks).toString("utf8");
              if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return fail();
              // Reject sparse, merged or formula-based sheets before the XLSX parser allocates cells.
              if (/<(?:[\w.-]+:)?worksheet[\s>]/i.test(xml)) {
                if (/<(?:[\w.-]+:)?(?:f|mergeCell)[\s/>]/i.test(xml))
                  return fail();
                let cells = 0,
                  rows = 0;
                for (const match of xml.matchAll(
                  /<(?:[\w.-]+:)?(row|c)(?=[\s/>])([^<>]*)>/gi,
                )) {
                  const attrs = match[2],
                    ref = /(?:^|\s)r\s*=\s*(?:"([^"]+)"|'([^']+)')/.exec(attrs);
                  const value = ref?.[1] ?? ref?.[2] ?? "";
                  const coordinate =
                    match[1].toLowerCase() === "row"
                      ? /^(\d{1,3})$/.exec(value)
                      : /^[A-D](\d{1,3})$/.exec(value);
                  if (
                    !coordinate ||
                    +coordinate[1] < 1 ||
                    +coordinate[1] > MAX_ROWS + 1
                  )
                    return fail();
                  if (
                    match[1].toLowerCase() === "row"
                      ? ++rows > MAX_ROWS + 1
                      : ++cells > 4 * (MAX_ROWS + 1)
                  )
                    return fail();
                }
              }
              zip.readEntry();
            });
          });
        });
        zip.readEntry();
      },
    );
  });
}
const norm = (v: unknown) =>
  typeof v === "string" ? v.trim().normalize("NFKC").toLowerCase() : "";
const statuses: Record<string, AvailabilityEntry["type"]> = {
  all_day: "ALL_DAY",
  "hele dag": "ALL_DAY",
  beschikbaar: "ALL_DAY",
  from: "FROM",
  vanaf: "FROM",
  until: "UNTIL",
  tot: "UNTIL",
  none: "NONE",
  "niet beschikbaar": "NONE",
};
function cellDate(v: unknown) {
  if (
    v instanceof Date &&
    Number.isFinite(v.getTime()) &&
    v.getTime() % 86400000 === 0
  )
    return dateKey(v);
  if (typeof v === "number" && Number.isInteger(v) && v >= 61 && v < 2958466)
    return dateKey(new Date(Date.UTC(1899, 11, 30) + v * 86400000));
  if (typeof v !== "string") return "";
  const s = v.trim(),
    m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : s;
}
function cellTime(v: unknown) {
  if (v == null || v === "") return null;
  if (
    typeof v === "number" &&
    v >= 0 &&
    v < 1 &&
    Math.abs(v * 1440 - Math.round(v * 1440)) < 0.00001
  ) {
    const n = Math.round(v * 1440);
    return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
  }
  if (
    v instanceof Date &&
    Number.isFinite(v.getTime()) &&
    v.getUTCFullYear() === 1899 &&
    !v.getUTCSeconds() &&
    !v.getUTCMilliseconds()
  )
    return v.toISOString().slice(11, 16);
  if (typeof v === "string") {
    const s = v.trim();
    return s === "" ? null : /^\d:\d{2}$/.test(s) ? "0" + s : s;
  }
  return "ongeldig";
}
export type ImportRow = AvailabilityEntry & { employee: string; row: number };
export async function readAvailabilityFile(name: string, buffer: Buffer) {
  if (!buffer.length || buffer.length > MAX_IMPORT_BYTES)
    throw new ApiError(400, "Bestand moet kleiner zijn dan 1 MB.");
  let rows: unknown[][], source: string;
  try {
    if (/\.csv$/i.test(name)) {
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      const delimiter = raw.split(/\r?\n/, 1)[0].includes(";") ? ";" : ",";
      rows = parse(raw, {
        bom: true,
        delimiter,
        skip_empty_lines: true,
        trim: true,
        max_record_size: 4000,
      });
      source = "import_csv";
    } else if (/\.xlsx$/i.test(name)) {
      await inspectArchive(buffer);
      rows = await readSheet(buffer, 1);
      source = "import_excel";
    } else throw new ApiError(400, "Upload een .xlsx- of .csv-bestand.");
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      400,
      "Bestand kan niet worden gelezen. Gebruik het downloadbare voorbeeld.",
    );
  }
  if (
    rows.length < 2 ||
    rows.length > MAX_ROWS + 1 ||
    rows[0].length !== 4 ||
    rows[0].map(norm).join(",") !== "medewerker,datum,beschikbaarheid,tijd"
  )
    throw new ApiError(
      400,
      "Gebruik de vier kolommen medewerker, datum, beschikbaarheid, tijd (maximaal 700 regels).",
    );
  const errors: string[] = [],
    parsed: ImportRow[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.every((v) => v == null || v === "")) continue;
    const [employee, d, status, t] = row;
    const date = cellDate(d),
      type = Object.hasOwn(statuses, norm(status))
        ? statuses[norm(status)]
        : undefined,
      time = cellTime(t);
    const timed = type === "FROM" || type === "UNTIL";
    if (
      row.length !== 4 ||
      !norm(employee) ||
      norm(employee).length > 254 ||
      !parseDate(date) ||
      !type ||
      (timed ? !time || !/^([01]\d|2[0-3]):(00|30)$/.test(time) : time !== null)
    ) {
      errors.push(
        `Regel ${i + 1}: vul medewerker, geldige datum, status en zo nodig tijd in.`,
      );
      continue;
    }
    parsed.push({ employee: norm(employee), date, type, time, row: i + 1 });
  }
  if (!parsed.length && !errors.length)
    errors.push("Geen beschikbaarheid gevonden.");
  return { rows: parsed, errors, source };
}
export async function importAvailability(
  actor: Actor,
  weekId: number,
  file: Awaited<ReturnType<typeof readAvailabilityFile>>,
  commitToken?: string,
  overwrite = false,
) {
  if (!canPlan(actor)) throw new ApiError(403, "Onvoldoende rechten");
  return mutateCompany(actor.companyId, async (tx) => {
    const week = await draftWeek(tx, actor, weekId);
    const users = await tx.user.findMany({
      where: {
        companyId: actor.companyId,
        active: true,
        planningEnabled: true,
      },
      select: {
        id: true,
        name: true,
        email: true,
        availabilityWeeks: {
          where: { weekId },
          include: { items: { orderBy: { date: "asc" } } },
        },
      },
      orderBy: { id: "asc" },
    });
    const errors = [...file.errors],
      grouped = new Map<number, ImportRow[]>();
    for (const r of file.rows) {
      const matches = users.filter(
        (u) => norm(u.email) === r.employee || norm(u.name) === r.employee,
      );
      if (matches.length !== 1) {
        errors.push(
          `Regel ${r.row}: medewerker onbekend of niet uniek; gebruik het exacte e-mailadres.`,
        );
        continue;
      }
      const id = matches[0].id;
      grouped.set(id, [...(grouped.get(id) ?? []), r]);
    }
    const people = [];
    for (const [userId, rows] of grouped) {
      const u = users.find((u) => u.id === userId)!;
      const entries = parseEntries(rows, week.isoYear, week.isoWeek);
      if (!entries) {
        errors.push(
          `Regels vanaf ${rows[0].row}: ${u.name ?? u.email} moet zeven unieke dagen van deze week hebben.`,
        );
        continue;
      }
      const current = u.availabilityWeeks[0];
      people.push({
        userId,
        name: u.name ?? u.email,
        entries,
        existing: !!current?.submittedAt || !!current?.items.length,
        current: current
          ? {
              id: current.id,
              updatedAt: current.updatedAt,
              items: current.items,
            }
          : null,
      });
    }
    people.sort((a, b) => a.userId - b.userId);
    const token = createHash("sha256")
      .update(JSON.stringify({ weekId, source: file.source, people, errors }))
      .digest("hex");
    const result = {
      token,
      errors,
      people: people.map(({ current, ...p }) => p),
      requiresOverwrite: people.some((p) => p.existing),
    };
    if (commitToken === undefined) return { ...result, imported: 0 };
    if (errors.length || !people.length || token !== commitToken)
      throw new ApiError(
        409,
        "Import niet opgeslagen. Controleer het bestand en maak een nieuw voorbeeld.",
      );
    if (result.requiresOverwrite && !overwrite)
      throw new ApiError(
        409,
        "Bevestig het overschrijven van bestaande beschikbaarheid.",
      );
    for (const p of people) {
      const record = await tx.availabilityWeek.upsert({
        where: { userId_weekId: { userId: p.userId, weekId } },
        create: {
          userId: p.userId,
          weekId,
          source: file.source,
          submittedAt: new Date(),
        },
        update: { source: file.source, submittedAt: new Date() },
      });
      await tx.availabilityItem.deleteMany({
        where: { weekAvailId: record.id },
      });
      await tx.availabilityItem.createMany({
        data: p.entries.map((e) => ({
          weekAvailId: record.id,
          date: new Date(e.date + "T00:00:00Z"),
          type: e.type,
          time: e.time,
        })),
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "AVAILABILITY_IMPORTED",
          entity: "AvailabilityWeek",
          entityId: record.id,
          after: { source: file.source, overwritten: p.existing },
        },
      });
    }
    return { ...result, imported: people.length };
  });
}
