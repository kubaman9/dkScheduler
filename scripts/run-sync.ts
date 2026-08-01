/**
 * Run the ZenPlanner sync locally, outside Next.js:
 *
 *   npm run sync:classes
 *
 * Useful for testing the scraper or partner API without deploying. Prints the
 * same result the cron route returns and writes a `syncLogs` entry.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

loadEnvFile(".env.local");
loadEnvFile(".env");

function loadEnvFile(file: string): void {
  try {
    const contents = readFileSync(resolve(process.cwd(), file), "utf8");
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (!match) continue;
      const [, key, rawValue] = match;
      if (process.env[key] !== undefined) continue;
      process.env[key] = rawValue.replace(/^["']|["']$/g, "");
    }
  } catch {
    // File is optional.
  }
}

async function main() {
  const { runSync } = await import("../src/lib/zenplanner/sync.ts");
  const { dbDisconnect } = await import("../src/lib/mongodb.ts");

  const result = await runSync({ trigger: "cli" });
  console.log(JSON.stringify(result, null, 2));

  await dbDisconnect();
  process.exit(result.status === "failed" ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
