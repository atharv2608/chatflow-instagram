import { defineConfig } from "drizzle-kit";

// Only used to generate migration files. scripts/migrate.mjs applies them.
export default defineConfig({ dialect: "postgresql", schema: "./lib/schema.ts", out: "./drizzle" });
