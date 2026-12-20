import { parseArgs } from "node:util";
import bcrypt from "bcryptjs";
import { v7 as uuid } from "uuid";
import { openTarget } from "./target-db";

/**
 * Buat akun peran Anggota untuk setiap anggota aktif yang belum punya akun.
 * Tanpa --tulis hanya menampilkan rencana. Akun yang sudah ada tidak pernah diubah.
 *
 *   pnpm db:member-accounts --pin=<6 angka>             # periksa saja
 *   pnpm db:member-accounts --pin=<6 angka> --tulis     # simpan
 *   --kecuali="Nama Satu,Nama Dua"                      # lewati anggota ini
 *   --env=.env.supabase                                 # bawaan
 */
const { values: opt } = parseArgs({
  options: {
    pin: { type: "string" },
    kecuali: { type: "string", default: "" },
    env: { type: "string", default: ".env.supabase" },
    tulis: { type: "boolean", default: false },
  },
});

const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** "Budi Santoso" menjadi "budi.santoso"; bila sudah terpakai: budi.santoso2, budi.santoso3, ... */
function makeUsername(fullName: string, taken: Set<string>): string {
  const base = fullName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 27);
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}${n}`;
  // Aturan yang sama dengan src/app/api/users/route.ts
  if (!/^[a-z0-9._-]{3,30}$/.test(name))
    throw new Error(`Tidak bisa membuat username untuk "${fullName}"`);
  taken.add(name);
  return name;
}

async function main() {
  const pin = opt.pin ?? "";
  if (!/^\d{6}$/.test(pin)) throw new Error("--pin wajib 6 angka");

  const prisma = openTarget(opt.env);
  try {
    const orgs = await prisma.organization.findMany({ select: { id: true, name: true } });
    if (orgs.length !== 1)
      throw new Error(`Harus ada tepat 1 organisasi di database, ditemukan ${orgs.length}`);
    const organizationId = orgs[0].id;

    const [members, users] = await Promise.all([
      prisma.member.findMany({
        where: { organizationId, deletedAt: null, status: "aktif", user: null },
        select: { id: true, fullName: true },
        orderBy: { fullName: "asc" },
      }),
      // Termasuk yang terhapus: username tetap unik di database.
      prisma.user.findMany({ where: { organizationId }, select: { username: true } }),
    ]);

    const except = new Set(opt.kecuali.split(",").map(normalize).filter(Boolean));
    for (const name of except)
      if (!members.some((m) => normalize(m.fullName) === name))
        throw new Error(`--kecuali: "${name}" tidak ada di daftar anggota tanpa akun`);

    const taken = new Set(users.map((u) => u.username));
    const plan = members
      .filter((m) => !except.has(normalize(m.fullName)))
      .map((m) => ({ ...m, username: makeUsername(m.fullName, taken) }));

    console.log(`Organisasi: ${orgs[0].name} (${users.length} akun sekarang)`);
    console.log(`Dilewati atas permintaan: ${except.size}`);
    console.log(`Akun baru: ${plan.length}`);
    for (const p of plan) console.log(`  ${p.fullName} | ${p.username}`);
    if (!opt.tulis) {
      console.log("Baru pemeriksaan. Tambahkan --tulis untuk menyimpan.");
      return;
    }

    const data = [];
    for (const p of plan)
      data.push({
        id: uuid(),
        organizationId,
        memberId: p.id,
        username: p.username,
        credentialHash: await bcrypt.hash(pin, 10),
        role: "anggota",
      });
    // Satu perintah INSERT: bila satu baris bentrok, tidak ada yang tersimpan.
    const { count } = await prisma.user.createMany({ data });
    console.log(`Selesai, ${count} akun tersimpan.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
