import prisma from "../src/lib/db";
import { assertTestDb } from "./test-db-guard";
import { makeFixture } from "./fixtures";
assertTestDb();
makeFixture(prisma)
  .then((f) =>
    console.log(
      JSON.stringify(
        {
          company: f.company.name,
          planner: f.manager.email,
          admin: f.admin.email,
          employee: f.team[0].email,
          week: "2026-W52",
        },
        null,
        2,
      ),
    ),
  )
  .finally(() => prisma.$disconnect());
