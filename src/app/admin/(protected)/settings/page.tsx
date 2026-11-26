"use client";

import { useEffect, useState, type FormEvent } from "react";

interface SettingsPayload {
  violationsPerLock: number;
  lockDurationSeconds: number;
  allowedIpPrefixes: string;
}

export default function AdminSettingsPage() {
  const [violationsPerLock, setViolationsPerLock] = useState(3);
  const [lockDurationSeconds, setLockDurationSeconds] = useState(60);
  const [allowedIpPrefixes, setAllowedIpPrefixes] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  useEffect(() => {
    let active = true;
    async function loadSettings() {
      setIsLoading(true);
      try {
        const response = await fetch("/api/admin/settings", { cache: "no-store" });
        const data = (await response.json()) as {
          ok: boolean;
          message?: string;
          settings?: SettingsPayload;
        };
        if (!active) return;

        if (!response.ok || !data.ok || !data.settings) {
          setNotice({
            type: "error",
            text: data.message ?? "Gagal memuat pengaturan.",
          });
          return;
        }

        setViolationsPerLock(data.settings.violationsPerLock);
        setLockDurationSeconds(data.settings.lockDurationSeconds);
        setAllowedIpPrefixes(data.settings.allowedIpPrefixes);
      } catch {
        if (active) {
          setNotice({ type: "error", text: "Koneksi gagal saat memuat pengaturan." });
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void loadSettings();
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setIsSaving(true);

    try {
      const response = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          violationsPerLock: Number(violationsPerLock),
          lockDurationSeconds: Number(lockDurationSeconds),
          allowedIpPrefixes,
        }),
      });

      const data = (await response.json()) as {
        ok: boolean;
        message?: string;
        settings?: SettingsPayload;
      };

      if (!response.ok || !data.ok || !data.settings) {
        setNotice({
          type: "error",
          text: data.message ?? "Gagal menyimpan pengaturan.",
        });
        return;
      }

      setViolationsPerLock(data.settings.violationsPerLock);
      setLockDurationSeconds(data.settings.lockDurationSeconds);
      setAllowedIpPrefixes(data.settings.allowedIpPrefixes);
      setNotice({ type: "success", text: "Pengaturan sistem berhasil disimpan." });
    } catch {
      setNotice({ type: "error", text: "Koneksi gagal saat menyimpan pengaturan." });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Pengaturan Keamanan &amp; Jaringan</h1>
        <p className="text-sm text-slate-600 mt-1">
          Atur toleransi anti-curang dan pembatasan prefix IP ruang ujian.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium ${
            notice.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {isLoading ? (
          <p className="py-8 text-center text-sm text-slate-500">Memuat pengaturan...</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="violations-per-lock"
                  className="block text-sm font-semibold text-slate-800 mb-1"
                >
                  Batas Pelanggaran Sebelum Terkunci
                </label>
                <input
                  id="violations-per-lock"
                  type="number"
                  required
                  min={1}
                  max={20}
                  value={violationsPerLock}
                  onChange={(e) => setViolationsPerLock(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <p className="text-xs text-slate-500 mt-1">
                  Rentang 1–20. Setiap kelipatan jumlah ini, layar ujian peserta terkunci sementara.
                </p>
              </div>

              <div>
                <label
                  htmlFor="lock-duration"
                  className="block text-sm font-semibold text-slate-800 mb-1"
                >
                  Durasi Kunci Layar (Detik)
                </label>
                <input
                  id="lock-duration"
                  type="number"
                  required
                  min={5}
                  max={3600}
                  value={lockDurationSeconds}
                  onChange={(e) => setLockDurationSeconds(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <p className="text-xs text-slate-500 mt-1">
                  Rentang 5–3600 detik (contoh: 60 detik = 1 menit).
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="allowed-ip-prefixes"
                className="block text-sm font-semibold text-slate-800 mb-1"
              >
                Prefix / Alamat IP yang Diizinkan (Opsional)
              </label>
              <textarea
                id="allowed-ip-prefixes"
                rows={4}
                maxLength={2000}
                value={allowedIpPrefixes}
                onChange={(e) => setAllowedIpPrefixes(e.target.value)}
                placeholder={"Contoh:\n192.168.10.\n10.20.0.15\n127.0.0.1"}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <p className="text-xs text-slate-500 mt-1">
                Pisahkan dengan koma atau baris baru. Kosongkan jika peserta diizinkan mengakses ujian dari jaringan mana saja.
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="submit"
                disabled={isSaving}
                className="rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
              >
                {isSaving ? "Menyimpan..." : "Simpan Pengaturan"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
