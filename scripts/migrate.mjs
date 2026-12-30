// Applies the files in ./drizzle. Run: npm run db:migrate
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// Migrations need a session connection, which Supabase's pooler serves on port 5432.
const url = new URL(process.env.DATABASE_URL);
url.port = "5432";
const sql = postgres(url.href, { max: 1, ssl: { ca: process.env.DATABASE_CA_CERT } });
await migrate(drizzle(sql), { migrationsFolder: "drizzle" });
await sql.end();
console.log("Migrations applied");
