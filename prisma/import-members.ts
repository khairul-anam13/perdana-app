import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { v7 as uuid } from "uuid";
import { memberFormSchema, type MemberForm } from "../src/features/anggota/schema";
import { todayISO } from "../src/lib/format/tanggal";
import { openTarget } from "./target-db";

/**
 * Impor anggota dari CSV. Tanpa --tulis hanya memeriksa dan menampilkan ringkasan.
 * Nama yang sudah ada di database (nama lengkap atau panggilan) dilewati, jadi aman dijalankan ulang.
 *
 *   pnpm db:import-members                          # periksa saja
 *   pnpm db:import-members --tulis                  # simpan
 *   --file=data/anggota.csv   --env=.env.supabase   # bawaan
 *   --tanpa-tanggal-lahir                           # izinkan tanggal lahir kosong
 *
 * Alamat database hanya dibaca dari file --env, tidak pernah dari .env, supaya tujuannya selalu jelas.
 */
const { values: opt } = parseArgs({
  options: {
    file: { type: "string", default: "data/anggota.csv" },
    env: { type: "string", default: ".env.supabase" },
    tulis: { type: "boolean", default: false },
    "tanpa-tanggal-lahir": { type: "boolean", default: false },
  },
});

const COLUMNS = [
  "nama_lengkap",
  "panggilan",
  "jenis_kelamin",
  "tanggal_lahir",
  "tanggal_bergabung",
  "jabatan",
  "status",
  "hp",
  "dusun",
  "alamat",
] as const;

const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** CSV dengan pemisah koma atau titik koma, termasuk isian berkutip. */
function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0];
  const sep = firstLine.includes(";") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (quoted) throw new Error("CSV rusak: tanda kutip tidak ditutup");
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** HARI/BULAN/TAHUN atau YYYY-MM-DD menjadi YYYY-MM-DD. Selain itu dikembalikan apa adanya agar ditolak. */
function toIso(s: string): string {
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : s;
}

/** Excel membuang nol di depan nomor HP: 812... menjadi 0812... */
const toPhone = (s: string) => (/^8\d{7,12}$/.test(s) ? `0${s}` : s);

function readMembers(file: string) {
  const [header, ...rows] = parseCsv(readFileSync(file, "utf8"));
  const names = (header ?? []).map(normalize);
  const missing = COLUMNS.filter((c) => !names.includes(c));
  if (missing.length) throw new Error(`Kolom tidak ada di ${file}: ${missing.join(", ")}`);

  const members: MemberForm[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const get = (c: (typeof COLUMNS)[number]) => (row[names.indexOf(c)] ?? "").trim();
    const problems: string[] = [];

    const key = normalize(get("nama_lengkap"));
    if (key && seen.has(key)) problems.push("nama ganda di file");
    seen.add(key);

    const gender = get("jenis_kelamin").toUpperCase();
    if (gender !== "L" && gender !== "P") problems.push("jenis kelamin harus L atau P");
    const birthDate = toIso(get("tanggal_lahir"));
    if (!birthDate && !opt["tanpa-tanggal-lahir"]) problems.push("tanggal lahir kosong");
    // Wajib di database; bila kosong pakai hari ini, sama dengan bawaan formulir app.
    const joinedAt = toIso(get("tanggal_bergabung")) || todayISO();

    const parsed = memberFormSchema.safeParse({
      fullName: get("nama_lengkap"),
      nickname: get("panggilan") || null,
      gender,
      birthDate: birthDate || null,
      phone: toPhone(get("hp")) || null,
      address: get("alamat") || null,
      dusun: get("dusun") || null,
      position: get("jabatan") || "Anggota",
      status: get("status").toLowerCase() || "aktif",
      joinedAt,
    });
    if (!parsed.success)
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0]);
        if (field === "gender") continue; // sudah dilaporkan
        problems.push(`${field}: ${issue.message}`);
      }

    if (problems.length)
      errors.push(
        `Baris ${i + 2} (${get("nama_lengkap") || "tanpa nama"}): ${problems.join("; ")}`,
      );
    else if (parsed.success) members.push(parsed.data);
  });
  return { members, errors, total: rows.length };
}

const longDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "-";

async function main() {
  const { members, errors, total } = readMembers(opt.file);
  console.log(
    `${opt.file}: ${total} baris, ${members.length} siap, ${errors.length} perlu dilengkapi.`,
  );
  if (errors.length) {
    for (const e of errors) console.log(`  ${e}`);
    throw new Error("Lengkapi file dulu. Tidak ada yang ditulis.");
  }

  const prisma = openTarget(opt.env);
  try {
    await prisma.$transaction(
      async (tx) => {
        const orgs = await tx.organization.findMany({ select: { id: true, name: true } });
        if (orgs.length !== 1)
          throw new Error(`Harus ada tepat 1 organisasi di database, ditemukan ${orgs.length}`);
        const org = orgs[0];
        // Kunci yang sama dengan push (src/server/db.ts): server_seq tetap ter-commit berurutan.
        if (opt.tulis) await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${org.id}))`;

        const existing = await tx.member.findMany({
          where: { organizationId: org.id, deletedAt: null },
          select: { fullName: true, nickname: true },
        });
        const firstWord = (s: string) => normalize(s).split(" ")[0];
        const fresh: MemberForm[] = [];
        const skipped: string[] = [];
        const similar: string[] = [];
        for (const m of members) {
          const key = normalize(m.fullName);
          if (
            existing.some((e) => [e.fullName, e.nickname ?? ""].some((n) => normalize(n) === key))
          ) {
            skipped.push(m.fullName);
            continue;
          }
          fresh.push(m);
          const near = existing.filter((e) =>
            [e.fullName, e.nickname ?? ""].some((n) => firstWord(n) === firstWord(m.fullName)),
          );
          if (near.length)
            similar.push(`${m.fullName} ~ ${near.map((e) => e.fullName).join(", ")}`);
        }

        console.log(`Organisasi: ${org.name} (${existing.length} anggota sekarang)`);
        console.log(`Dilewati karena sudah ada: ${skipped.length ? skipped.join(", ") : "-"}`);
        if (similar.length) {
          console.log("PERIKSA, mirip dengan anggota yang sudah ada (tetap dianggap orang baru):");
          for (const s of similar) console.log(`  ${s}`);
        }
        console.log(`Anggota baru: ${fresh.length}`);
        for (const m of fresh)
          console.log(
            `  ${m.fullName} | ${m.gender} | lahir ${longDate(m.birthDate)} | gabung ${longDate(m.joinedAt)} | ${m.position} | ${m.status}`,
          );

        if (!opt.tulis) return;
        const { count } = await tx.member.createMany({
          data: fresh.map((m) => ({
            ...m,
            id: uuid(),
            organizationId: org.id,
            birthDate: m.birthDate ? new Date(m.birthDate) : null,
            joinedAt: new Date(m.joinedAt),
          })),
        });
        if (count !== fresh.length) throw new Error("Jumlah tersimpan tidak cocok, dibatalkan");
      },
      { timeout: 30_000, maxWait: 15_000 },
    );
    console.log(
      opt.tulis ? "Selesai, tersimpan." : "Baru pemeriksaan. Tambahkan --tulis untuk menyimpan.",
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
