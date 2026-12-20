import { describe, expect, it } from "vitest";
import { accessText, shareableAccounts } from "./share";

const acc = (username: string, memberName: string | null, role = "anggota", active = true) => ({
  username,
  memberName,
  role,
  active,
});

describe("bagikan akses", () => {
  const users = [
    acc("zaki", "Zaki"),
    acc("budi.santoso", "Budi Santoso"),
    acc("ketua1", null, "ketua"),
    acc("admin1", null, "admin"),
    acc("sari", "Sari", "sekretaris"),
    acc("lama", "Lama", "anggota", false),
    acc("tanpa.nama", null),
  ];

  it("hanya akun anggota aktif, urut nama", () => {
    expect(shareableAccounts(users).map((u) => u.username)).toEqual([
      "budi.santoso",
      "tanpa.nama",
      "zaki",
    ]);
  });

  it("memuat tautan dan username, tanpa akun pengurus atau nonaktif", () => {
    const text = accessText({ orgName: "Perdana", loginUrl: "https://contoh.test/login", users });
    expect(text).toContain("https://contoh.test/login");
    expect(text).toContain("1. Budi Santoso: budi.santoso");
    expect(text).toContain("3. Zaki: zaki");
    for (const hidden of ["ketua1", "admin1", "sari", "lama"]) expect(text).not.toContain(hidden);
  });
});
