"use strict";

// Vercel Preview shares the production database credentials but must never
// mutate the live schema. Apply pending migrations only during Production builds.
if (process.env.VERCEL_ENV !== "production") {
  console.log("Skipping VerifyFlow database migrations outside Production.");
  process.exit(0);
}

require("../db/migrate");
