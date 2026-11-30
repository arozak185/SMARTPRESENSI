import { useState, type FormEvent } from 'react';
import { Camera, Eye, EyeOff, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';

export function LoginPage({ onOpenKiosk }: { onOpenKiosk?: () => void }) {
  const { needsSetup, schoolName, login, bootstrapAdmin } = useAuth();
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [includeStarterData, setIncludeStarterData] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg('Username/email dan kata sandi wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      await login(email, password);
      showToast('Berhasil Masuk', 'Selamat datang di SMART PRESENSI.', 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (name.trim().length < 3) {
      setErrorMsg('Nama lengkap administrator minimal 3 karakter.');
      return;
    }
    if (email.trim().length < 3 || /\s/.test(email.trim())) {
      setErrorMsg('Username atau email minimal 3 karakter tanpa spasi.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Kata sandi minimal 8 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    setSubmitting(true);
    try {
      await bootstrapAdmin({
        name: name.trim(),
        email: email.trim(),
        password,
        includeStarterData,
      });
      showToast(
        'Administrator Berhasil Dibuat',
        'Sistem SMART PRESENSI siap digunakan.',
        'success'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat akun administrator.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12">
      {/* Left Institutional Showcase */}
      <div className="hidden lg:flex lg:col-span-7 relative bg-[#0B1D3A] overflow-hidden flex-col justify-between p-10 text-white">
        <img
          src="/src/assets/images/login_campus_backdrop_1795785675995.jpg"
          alt="Lingkungan Kampus SMK As-Syafi'iyah"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-40"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B1D3A] via-[#0B1D3A]/65 to-[#0B1D3A]/40" />

        <div className="relative z-10 flex items-center gap-4">
          <img
            src="/src/assets/images/school_emblem_logo_1795785674218.jpg"
            alt="Logo SMK As-Syafi'iyah"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-xl object-cover bg-white p-1"
          />
          <div>
            <div className="font-display font-bold text-lg tracking-tight">SMART PRESENSI</div>
            <div className="text-sm text-slate-200">{schoolName}</div>
          </div>
        </div>

        <div className="relative z-10 max-w-xl space-y-5">
          <h2 className="font-display text-3xl font-bold leading-tight text-balance">
            Sistem Informasi Presensi Siswa Berbasis Pengenalan Wajah
          </h2>
          <p className="text-sm text-slate-200 leading-relaxed">
            Pencatatan kehadiran terpadu menggunakan deteksi biometrik wajah, verifikasi keaslian
            liveness, pemantauan piket harian, pembinaan wali kelas, serta rekapitulasi laporan
            resmi berbasis waktu resmi server Asia/Jakarta (WIB).
          </p>

          <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/15 text-xs">
            <div>
              <div className="font-semibold text-white">128-D Face Embedding</div>
              <div className="text-slate-300 mt-0.5">Terenkripsi AES-256-GCM</div>
            </div>
            <div>
              <div className="font-semibold text-white">Hak Akses 4 Peran</div>
              <div className="text-slate-300 mt-0.5">Admin, Piket, Wali, Guru</div>
            </div>
            <div>
              <div className="font-semibold text-white">Kepatuhan UU PDP</div>
              <div className="text-slate-300 mt-0.5">UU No. 27 Tahun 2022</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Auth Card */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10 bg-white">
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center gap-3 lg:hidden">
            <img
              src="/src/assets/images/school_emblem_logo_1795785674218.jpg"
              alt="Logo SMK As-Syafi'iyah"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-lg object-cover border border-slate-200 p-0.5"
            />
            <div>
              <div className="font-display font-bold text-base text-slate-900">SMART PRESENSI</div>
              <div className="text-xs text-slate-500">{schoolName}</div>
            </div>
          </div>

          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              {needsSetup ? 'Inisialisasi Super Admin' : 'Masuk ke Sistem'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {needsSetup
                ? 'Buat akun Administrator pertama untuk mengaktifkan pengelolaan presensi sekolah.'
                : 'Masukkan kredensial akun sekolah Anda untuk melanjutkan.'}
            </p>
          </div>

          {needsSetup && (
            <div className="p-3.5 rounded-lg border border-blue-200 bg-blue-50 text-xs text-blue-900 leading-relaxed">
              Belum ada akun bawaan (default) di database Supabase. Silakan isi form di bawah untuk
              membuat akun <strong>Super Admin</strong> pertama Anda dan langsung masuk ke sistem.
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 font-medium">
              {errorMsg}
            </div>
          )}

          {needsSetup ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nama Lengkap Administrator
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Drs. Ahmad Rozak"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Username atau Email Resmi Sekolah
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="administrator atau admin@smkassyafiiyah.sch.id"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Kata Sandi (Minimal 8 Karakter)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Tampilkan sandi"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Konfirmasi Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi kata sandi"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeStarterData}
                  onChange={(e) => setIncludeStarterData(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  Muat struktur awal SMK As-Syafi&apos;iyah (Jurusan RPL/TKJ/AKL, Kelas, Guru,
                  Jadwal &amp; 8 siswa contoh) agar seluruh modul dapat langsung diuji.
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-blue-400 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                {submitting ? 'Menyiapkan Akun...' : 'Aktifkan Sistem & Masuk'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Username atau Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="administrator atau nama@smkassyafiiyah.sch.id"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Tampilkan sandi"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-blue-400 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                {submitting ? 'Memverifikasi...' : 'Masuk'}
              </button>
            </form>
          )}

          {onOpenKiosk && (
            <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/70 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs">
                <div className="font-semibold text-[#0B1D3A]">
                  Kios Presensi Wajah Langsung
                </div>
                <div className="text-slate-600 mt-0.5">
                  Catat presensi datang &amp; pulang tanpa perlu login admin/piket.
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenKiosk}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0B1D3A] hover:bg-[#142F5C] text-white text-xs font-semibold rounded-lg whitespace-nowrap"
              >
                <Camera className="w-4 h-4" />
                <span>Buka Kios (/presensi)</span>
              </button>
            </div>
          )}

          <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#0B1D3A] shrink-0 mt-0.5" />
            <p className="text-xs text-slate-600 leading-relaxed">
              Pemberitahuan Privasi (UU No. 27 Tahun 2022): Sistem ini memproses data biometrik
              wajah siswa dalam bentuk vektor terenkripsi semata-mata untuk kepentingan presensi
              resmi sekolah atas persetujuan orang tua/wali.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
