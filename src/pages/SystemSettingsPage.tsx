import { useEffect, useState, type FormEvent } from 'react';
import { Copy, Database, ExternalLink, Save, ShieldCheck } from 'lucide-react';
import { useMasterData } from '../hooks/useMasterData';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import { DAY_NAMES } from '../utils/jakartaTime';

export function SystemSettingsPage() {
  const { master, refreshMaster } = useMasterData();
  const { showToast } = useToast();

  const [schoolName, setSchoolName] = useState("SMK As-Syafi'iyah");
  const [startTime, setStartTime] = useState('06:00');
  const [onTimeLimit, setOnTimeLimit] = useState('07:00');
  const [lateLimit, setLateLimit] = useState('08:30');
  const [closeTime, setCloseTime] = useState('11:00');
  const [checkOutStartTime, setCheckOutStartTime] = useState('12:00');
  const [checkOutEndTime, setCheckOutEndTime] = useState('18:00');
  const [effectiveDays, setEffectiveDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [lateToleranceMinutes, setLateToleranceMinutes] = useState(10);
  const [lowAttendanceThreshold, setLowAttendanceThreshold] = useState(85);
  const [faceMatchThreshold, setFaceMatchThreshold] = useState(0.48);
  const [livenessRequired, setLivenessRequired] = useState(true);
  const [biometricRetentionDays, setBiometricRetentionDays] = useState(365);
  const [whatsappGatewayEnabled, setWhatsappGatewayEnabled] = useState(false);
  const [whatsappWebhookUrl, setWhatsappWebhookUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [storageStatus, setStorageStatus] = useState<{
    storageMode: 'SUPABASE_POSTGRESQL' | 'SERVER_LOCAL_JSON';
    postgresConfigured: boolean;
    postgresConnected: boolean;
    postgresHostSummary: string | null;
    postgresErrorSummary: string | null;
  } | null>(null);

  useEffect(() => {
    void apiClient
      .getStorageStatus()
      .then((res) => setStorageStatus(res))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!master?.attendanceSettings) return;
    const s = master.attendanceSettings;
    setSchoolName(s.schoolName);
    setStartTime(s.startTime);
    setOnTimeLimit(s.onTimeLimit);
    setLateLimit(s.lateLimit);
    setCloseTime(s.closeTime);
    setCheckOutStartTime(s.checkOutStartTime || '12:00');
    setCheckOutEndTime(s.checkOutEndTime || '18:00');
    setEffectiveDays(s.effectiveDays);
    setLateToleranceMinutes(s.lateToleranceMinutes);
    setLowAttendanceThreshold(s.lowAttendanceThreshold);
    setFaceMatchThreshold(s.faceMatchThreshold);
    setLivenessRequired(s.livenessRequired);
    setBiometricRetentionDays(s.biometricRetentionDays);
    setWhatsappGatewayEnabled(s.whatsappGatewayEnabled);
    setWhatsappWebhookUrl(s.whatsappWebhookUrl);
  }, [master]);

  const toggleDay = (d: number) => {
    setEffectiveDays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiClient.updateSettings({
        schoolName,
        startTime,
        onTimeLimit,
        lateLimit,
        closeTime,
        checkOutStartTime,
        checkOutEndTime,
        effectiveDays,
        lateToleranceMinutes,
        lowAttendanceThreshold,
        faceMatchThreshold,
        livenessRequired,
        biometricRetentionDays,
        whatsappGatewayEnabled,
        whatsappWebhookUrl,
      });
      await refreshMaster();
      showToast('Pengaturan Disimpan', 'Kebijakan presensi dan biometrik telah diperbarui.', 'success');
    } catch (err) {
      showToast('Gagal Menyimpan', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Pengaturan Sistem, Kebijakan &amp; Privasi</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Konfigurasi jam operasional presensi (Asia/Jakarta), ambang batas pengenalan wajah,
          retensi biometrik UU PDP, dan status konfigurasi Firebase
        </p>
      </div>

      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs">
          <h3 className="text-sm font-semibold text-slate-900">Kebijakan Jam &amp; Hari Efektif</h3>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nama Sekolah</label>
            <input
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jam Mulai</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Batas Tepat Waktu</label>
              <input
                type="time"
                value={onTimeLimit}
                onChange={(e) => setOnTimeLimit(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Batas Terlambat</label>
              <input
                type="time"
                value={lateLimit}
                onChange={(e) => setLateLimit(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jam Penutupan</label>
              <input
                type="time"
                value={closeTime}
                onChange={(e) => setCloseTime(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Jam Mulai Presensi Pulang
              </label>
              <input
                type="time"
                value={checkOutStartTime}
                onChange={(e) => setCheckOutStartTime(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Jam Tutup Presensi Pulang
              </label>
              <input
                type="time"
                value={checkOutEndTime}
                onChange={(e) => setCheckOutEndTime(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1.5">Hari Efektif Mingguan</label>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6].map((d) => {
                const active = effectiveDays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleDay(d)}
                    className={`px-3 py-1.5 rounded-lg border font-medium ${
                      active
                        ? 'bg-[#0B1D3A] text-white border-[#0B1D3A]'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {DAY_NAMES[d]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Toleransi Terlambat (menit)</label>
              <input
                type="number"
                min={0}
                max={60}
                value={lateToleranceMinutes}
                onChange={(e) => setLateToleranceMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Batas Peringatan Hadir (%)</label>
              <input
                type="number"
                min={50}
                max={100}
                value={lowAttendanceThreshold}
                onChange={(e) => setLowAttendanceThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Ambang Jarak Wajah</label>
              <input
                type="number"
                step={0.01}
                min={0.3}
                max={0.7}
                value={faceMatchThreshold}
                onChange={(e) => setFaceMatchThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-3">
            <h4 className="font-semibold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
              <span>Keamanan Biometrik &amp; UU PDP No. 27 Tahun 2022</span>
            </h4>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={livenessRequired}
                onChange={(e) => setLivenessRequired(e.target.checked)}
              />
              <span>Wajibkan verifikasi Liveness Detection (berkedip / menoleh) pada kios presensi</span>
            </label>
            <div className="max-w-xs">
              <label className="block font-medium text-slate-700 mb-1">
                Kebijakan Retensi Data Biometrik (Hari)
              </label>
              <input
                type="number"
                min={30}
                max={1825}
                value={biometricRetentionDays}
                onChange={(e) => setBiometricRetentionDays(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <h4 className="font-semibold text-slate-900">Integrasi WhatsApp Gateway (Opsional)</h4>
            <p className="text-[11px] text-slate-500">
              Status saat ini: <strong>Belum Terhubung</strong>. Aplikasi tidak mengirim pesan
              WhatsApp simulasi sebelum URL webhook gateway resmi diisi dan diaktifkan.
            </p>
            <input
              type="url"
              value={whatsappWebhookUrl}
              onChange={(e) => setWhatsappWebhookUrl(e.target.value)}
              placeholder="https://gateway-sekolah.example.com/webhook/whatsapp"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={whatsappGatewayEnabled}
                onChange={(e) => setWhatsappGatewayEnabled(e.target.checked)}
              />
              <span>Aktifkan webhook notifikasi WhatsApp</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold rounded-lg"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
          </button>
        </div>

        {/* Right Column: Kiosk Link & Firebase Guide */}
        <div className="lg:col-span-5 space-y-5 text-xs">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ExternalLink className="w-4 h-4 text-[#1D4ED8]" />
              <span>Link Khusus Kios Presensi Langsung</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Gunakan tautan khusus ini pada perangkat kios lobi/gerbang sekolah agar siswa dapat
              melakukan presensi <strong>Datang</strong> maupun <strong>Pulang</strong> secara
              mandiri tanpa perlu masuk ke dashboard admin, piket, atau wali kelas terlebih dahulu.
            </p>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={`${window.location.origin}/presensi`}
                className="flex-1 px-3 py-2 border border-slate-300 rounded-lg bg-slate-50 font-mono text-[11px] text-slate-800"
              />
              <button
                type="button"
                onClick={() => {
                  const link = `${window.location.origin}/presensi`;
                  void navigator.clipboard.writeText(link).then(() => {
                    showToast('Link Kios Disalin', link, 'success');
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B1D3A] text-white rounded-lg font-semibold whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Database className="w-4 h-4 text-[#1D4ED8]" />
              <span>Status Database Supabase / PostgreSQL</span>
            </div>

            {storageStatus?.postgresConnected ? (
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 leading-relaxed">
                <strong>Terhubung ke PostgreSQL Supabase:</strong>{' '}
                <code className="font-mono">{storageStatus.postgresHostSummary}</code>. Seluruh 16
                tabel presensi dan templat wajah terenkripsi disinkronkan secara otomatis.
              </div>
            ) : storageStatus?.postgresConfigured && storageStatus.postgresErrorSummary ? (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 leading-relaxed">
                <strong>Koneksi PostgreSQL Perlu Perbaikan:</strong>{' '}
                {storageStatus.postgresErrorSummary}
              </div>
            ) : (
              <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 leading-relaxed">
                <strong>Mode Saat Ini:</strong> Penyimpanan lokal server (
                <code className="font-mono">data/smart_presensi_db.json</code>). Tambahkan variabel{' '}
                <code className="font-mono">DATABASE_URL</code> di panel <strong>Secrets</strong>{' '}
                untuk mengaktifkan PostgreSQL Supabase.
              </div>
            )}

            <p className="text-slate-600 leading-relaxed">
              Panduan menghubungkan ke <strong>Supabase PostgreSQL</strong> dengan aman:
            </p>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-700 leading-relaxed">
              <li>
                Di dashboard Supabase, pilih <strong>Connect → URI → Session Pooler</strong>{' '}
                (<code className="font-mono text-[11px]">*.pooler.supabase.com:5432</code>) agar
                kompatibel penuh dengan jaringan IPv4 server.
              </li>
              <li>
                Masukkan password asli tanpa tanda kurung siku{' '}
                <code className="font-mono">[ ]</code>, dan encode karakter khusus seperti{' '}
                <code className="font-mono">#</code> menjadi <code className="font-mono">%23</code>.
              </li>
              <li>
                Simpan <code className="font-mono">DATABASE_URL</code> dan{' '}
                <code className="font-mono">BIOMETRIC_ENCRYPTION_KEY</code> di panel{' '}
                <strong>Secrets</strong> server (jangan pernah menaruh password database di kode
                atau frontend).
              </li>
              <li>
                Saat server dimulai ulang dengan <code className="font-mono">DATABASE_URL</code>{' '}
                aktif, 16 tabel skema SMART PRESENSI otomatis dibuat di PostgreSQL Supabase.
              </li>
            </ol>
          </div>
        </div>
      </form>
    </div>
  );
}
