/**
 * Create (or promote) an admin account from the command line.
 *
 *   npm run seed:admin -- --email you@example.com --name "Your Name" --password "…"
 *
 * Reads .env.local / .env for MONGODB_URI. Safe to re-run: an existing account
 * is promoted to admin and its password left alone unless --password is given.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { createInterface } from "node:readline/promises";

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

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 ? process.argv[index + 1] : undefined;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is not set. Copy .env.example to .env.local first.");
    process.exit(1);
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const email = (arg("email") ?? (await rl.question("Admin email: "))).trim().toLowerCase();
  const name = arg("name") ?? (await rl.question("Full name: "));
  const password = arg("password") ?? (await rl.question("Password (min 8 chars): "));
  rl.close();

  if (!email || !name || password.length < 8) {
    console.error("Email, name and a password of at least 8 characters are required.");
    process.exit(1);
  }

  await mongoose.connect(uri);

  const users = mongoose.connection.collection("users");
  const existing = await users.findOne({ email });
  const passwordHash = await bcrypt.hash(password, 12);

  if (existing) {
    await users.updateOne(
      { _id: existing._id },
      { $set: { role: "admin", active: true, passwordHash, updatedAt: new Date() } },
    );
    console.log(`Promoted ${email} to admin and reset the password.`);
  } else {
    await users.insertOne({
      name,
      email,
      passwordHash,
      role: "admin",
      phone: "",
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    console.log(`Created admin ${email}.`);
  }

  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
