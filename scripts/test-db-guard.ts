// Integration tests/seed must never be permitted against a remotely hosted or production DB.
export function assertTestDb() {
  const u = new URL(process.env.DATABASE_URL ?? "");
  if (
    process.env.ROOSTERAPP_TEST_DB !== "1" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
    !/^\/[a-zA-Z0-9_]+_test$/.test(u.pathname)
  )
    throw new Error(
      "Use an isolated local *_test database with ROOSTERAPP_TEST_DB=1.",
    );
}
