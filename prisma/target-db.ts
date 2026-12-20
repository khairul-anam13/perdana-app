import { existsSync, readFileSync } from "node:fs";
import { parse as parseEnv } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

/**
 * Koneksi untuk skrip data. Alamat hanya dibaca dari file yang disebut (bukan dari lingkungan),
 * dan host tujuannya selalu dicetak, supaya jelas database mana yang akan ditulis.
 */
export function openTarget(envFile: string): PrismaClient {
  if (!existsSync(envFile)) throw new Error(`File ${envFile} belum ada`);
  const raw = parseEnv(readFileSync(envFile)).DATABASE_URL;
  if (!raw) throw new Error(`DATABASE_URL belum diisi di ${envFile}`);
  const target = new URL(raw);
  // Server di luar komputer ini selalu lewat koneksi terenkripsi.
  if (
    !["localhost", "127.0.0.1"].includes(target.hostname) &&
    !target.searchParams.has("sslmode")
  ) {
    target.searchParams.set("sslmode", "require");
    target.searchParams.set("uselibpqcompat", "true");
  }
  console.log(`Tujuan: ${target.host}`);
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: target.toString() }) });
}
