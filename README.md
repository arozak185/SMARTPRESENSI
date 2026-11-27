# SMART PRESENSI — SMK As-Syafi'iyah

Sistem Informasi Presensi Siswa Berbasis Face Recognition untuk SMK As-Syafi'iyah.

## Fitur Utama
- **Autentikasi & RBAC 4 Peran**: Super Admin, Petugas Piket, Wali Kelas (terkunci khusus kelas binaan pada backend), dan Guru Mata Pelajaran.
- **Face Recognition & Liveness Detection**: Menggunakan `@vladmandic/face-api` (TinyFaceDetector / SSD MobileNet v1, 68-point face landmarks, 128-d face embeddings), tantangan liveness acak (berkedip / menoleh kiri / menoleh kanan), serta pencocokan jarak Euclidean di server.
- **Keamanan Biometrik & UU PDP No. 27 Tahun 2022**: Vektor biometrik dienkripsi AES-256-GCM di server, pencatatan persetujuan orang tua/wali, dukungan jalur alternatif non-biometrik (opt-out), pencegahan presensi ganda per sesi, rate limiting, dan audit log lengkap.
- **Master Data & Kalender Akademik**: Pengelolaan siswa (impor/ekspor Excel), guru, kelas, jurusan, tahun pelajaran, kalender hari libur/efektif, dan jadwal mengajar.
- **Analitik & Laporan Resmi**: Rekapitulasi dengan rumus `(Hadir Tepat Waktu + Terlambat) / Total Hari Efektif × 100%`, grafik Recharts, serta ekspor **Excel (.xlsx)** dan **PDF resmi (.pdf)** lengkap dengan logo sekolah, tanggal cetak WIB, dan kolom tanda tangan.

## Instalasi & Menjalankan Secara Lokal

1. Instal dependensi:
   ```bash
   npm install
   ```
2. Jalankan server pengembangan (port 3000):
   ```bash
   npm run dev
   ```
3. Pada kunjungan pertama, buka browser di `http://localhost:3000` dan lengkapi formulir **Inisialisasi Super Admin** untuk mengklaim akun administrator pertama.

## Build & Deployment Produksi

```bash
npm run build
npm start
```

## Pengelolaan Database & Migrasi Firebase
- Secara bawaan (saat Firebase belum dikonfigurasi), data operasional tersimpan secara persisten dan atomik pada server di `data/smart_presensi_db.json` (15 koleksi terstruktur) dengan enkripsi AES-256-GCM untuk templat wajah.
- Gunakan menu **Backup Data** untuk mengekspor cadangan JSON atau memulihkan data.
- Panduan migrasi ke **Firebase Firestore & Firebase Authentication** tersedia langsung di halaman **Pengaturan Sistem -> Status & Panduan Konfigurasi Firebase**.
