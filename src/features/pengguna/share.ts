/** PIN awal akun anggota yang dibuat massal (`pnpm db:member-accounts`). */
export const DEFAULT_PIN = "123456";

type Account = { username: string; role: string; active: boolean; memberName: string | null };

/** Yang dibagikan hanya akun Anggota yang aktif. Akun pengurus tidak pernah ikut ke grup. */
export const shareableAccounts = <T extends Account>(users: T[]): T[] =>
  users
    .filter((u) => u.active && u.role === "anggota")
    .sort((a, b) => (a.memberName ?? a.username).localeCompare(b.memberName ?? b.username, "id"));

/** Teks ajakan masuk untuk grup WhatsApp. Murni, mudah diuji. */
export function accessText(opts: { orgName: string; loginUrl: string; users: Account[] }): string {
  return [
    `*APLIKASI ${opts.orgName.toUpperCase()}*`,
    "",
    `Buka: ${opts.loginUrl}`,
    `PIN awal: ${DEFAULT_PIN}`,
    "Kalau PIN Anda sudah diganti, pakai PIN yang baru.",
    "",
    "*Username*",
    ...shareableAccounts(opts.users).map(
      (u, i) => `${i + 1}. ${u.memberName ?? u.username}: ${u.username}`,
    ),
    "",
    "Masuk hanya dengan akun sendiri. Untuk ganti PIN, hubungi Ketua.",
  ].join("\n");
}
