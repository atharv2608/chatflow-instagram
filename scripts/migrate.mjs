// Applies the files in ./drizzle. Run: npm run db:migrate
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// Migrations need a session connection, which Supabase's pooler serves on port 5432.
const url = new URL(process.env.DATABASE_URL);
url.port = "5432";
const sql = postgres(url.href, { max: 1, ssl: { ca: process.env.DATABASE_CA_CERT } });
// Read by 0003_accounts.sql, which gives existing rows to this account
if (!/^\d*$/.test(process.env.IG_ACCOUNT_ID ?? "")) throw new Error("IG_ACCOUNT_ID must be numbers only");
await sql`select set_config('chatflow.account_id', ${process.env.IG_ACCOUNT_ID ?? ""}, false)`;
await migrate(drizzle(sql), { migrationsFolder: "drizzle" });
await sql.end();
console.log("Migrations applied");
