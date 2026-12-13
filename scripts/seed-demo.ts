/**
 * Load (or reset) the made-up demo data used by the public live demo:
 *
 *   npm run seed:demo
 *
 * Reads .env.local / .env for MONGODB_URI. Only records tagged as demo data
 * (emails @demo.example, class ids starting with "demo-") are removed first.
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
  const { seedDemoData, DEMO_ACCOUNTS, DEMO_PASSWORD } = await import("../src/lib/demo.ts");
  const { dbDisconnect } = await import("../src/lib/mongodb.ts");

  const result = await seedDemoData();
  console.log(JSON.stringify(result, null, 2));
  console.log("Demo sign-ins (password for all: " + DEMO_PASSWORD + "):");
  for (const account of DEMO_ACCOUNTS) console.log(`  ${account.role.padEnd(6)} ${account.email}`);

  await dbDisconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
