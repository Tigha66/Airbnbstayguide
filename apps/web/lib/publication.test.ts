import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { query, splitStatements, setQueryOverride } from "./db";
import { getPublishedProperty, listProperties } from "./repo";

it("enforces the exact term boundary and keeps the owner's content and independent Free slot", async () => {
  const pg = new PGlite();
  let instant = "2027-12-13T11:59:59Z";
  try {
    setQueryOverride(
      async (sql, args) =>
        (
          await pg.query(
            sql.replace(/\bnow\(\)/g, "'" + instant + "'::timestamptz"),
            args,
          )
        ).rows as Record<string, unknown>[],
    );
    for (const sql of splitStatements(
      readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"),
    ))
      await pg.exec(sql);
    const id = crypto.randomUUID();
    await query(
      "insert into users(id,email,plan) values($1,'term@example.test','free')",
      [id],
    );
    await query(
      `insert into properties(id,owner_id,slug,status,data,created_at) values
 ('a',$1,'one','published','{}','2026-01-01'),
 ('b',$1,'two','published','{"name":"Keep me"}','2026-02-01')`,
      [id],
    );
    await query(`insert into commissioned_guide_hosting(property_id,owner_id,payment_reference,agreement_version,agreement_accepted_at,payment_verified_at,published_at,starts_at,ends_at)
 select id,owner_id,'test-'||id,'qa-v1',created_at,created_at,'2026-12-13T12:00:00Z','2026-12-13T12:00:00Z','2027-12-13T12:00:00Z' from properties`);
    expect(await getPublishedProperty("two")).not.toBeNull();
    instant = "2027-12-13T12:00:00Z";
    expect(await getPublishedProperty("two")).toBeNull();
    expect(await getPublishedProperty("one")).not.toBeNull();
    expect((await listProperties(id))[1]).toMatchObject({
      status: "draft",
      name: "Keep me",
    });
  } finally {
    setQueryOverride(null);
    await pg.close();
  }
});
