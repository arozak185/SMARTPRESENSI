import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { RecapStudentRow, Student } from '../types/index';
import { getJakartaDisplayTimestamp } from '../utils/jakartaTime';

const SCHOOL_LOGO_PATH = '/src/assets/images/school_emblem_logo_1795785674218.jpg';

async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Logo gagal dimuat'));
      img.src = SCHOOL_LOGO_PATH;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    return null;
  }
}

export async function exportRecapToPdf(params: {
  title: string;
  periodLabel: string;
  classLabel: string;
  rows: RecapStudentRow[];
  averagePercentage: number;
  effectiveDays: number;
  signerTitle: string;
  signerName: string;
  fileName?: string;
}): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoData = await loadLogoDataUrl();

  if (logoData) {
    doc.addImage(logoData, 'JPEG', 14, 10, 20, 20);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(11, 29, 58);
  doc.text("SMK AS-SYAFI'IYAH", 38, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text('SMART PRESENSI — Sistem Informasi Presensi Siswa Berbasis Face Recognition', 38, 21.5);
  doc.text('Dokumen Laporan Kehadiran Resmi (Zona Waktu: Asia/Jakarta WIB)', 38, 26.5);

  doc.setDrawColor(11, 29, 58);
  doc.setLineWidth(0.6);
  doc.line(14, 33, 196, 33);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text(params.title, 14, 41);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Periode Laporan : ${params.periodLabel}`, 14, 47);
  doc.text(`Kelas / Lingkup : ${params.classLabel}`, 14, 52);
  doc.text(`Hari Efektif    : ${params.effectiveDays} hari`, 14, 57);
  doc.text(`Rata-rata Hadir : ${params.averagePercentage.toFixed(2)}%`, 125, 47);
  doc.text(`Tanggal Cetak   : ${getJakartaDisplayTimestamp()}`, 125, 52);

  autoTable(doc, {
    startY: 63,
    head: [['No', 'NIS', 'Nama Lengkap', 'Kelas', 'Hadir', 'Terlambat', 'Sakit', 'Izin', 'Alpa', 'Persentase']],
    body: params.rows.map((r, index) => [
      String(index + 1),
      r.nis,
      r.fullName,
      r.className,
      String(r.hadir),
      String(r.terlambat),
      String(r.sakit),
      String(r.izin),
      String(r.alpa),
      `${r.percentage.toFixed(2)}%`,
    ]),
    styles: {
      fontSize: 8.5,
      cellPadding: 2.3,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [11, 29, 58],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 22 },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const finalY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
  const signY = Math.min(255, finalY + 14);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Jakarta, ${getJakartaDisplayTimestamp().split(',')[0]}`, 135, signY);
  doc.text(params.signerTitle, 135, signY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(params.signerName, 135, signY + 25);

  doc.save(params.fileName ?? `Laporan_Presensi_${Date.now()}.pdf`);
}

export function exportRecapToExcel(params: {
  title: string;
  rows: RecapStudentRow[];
  fileName?: string;
}): void {
  const sheetData = params.rows.map((r, idx) => ({
    No: idx + 1,
    NIS: r.nis,
    NISN: r.nisn,
    'Nama Lengkap': r.fullName,
    Kelas: r.className,
    Jurusan: r.departmentName,
    'Hari Efektif': r.effectiveDays,
    'Hadir Tepat Waktu': r.hadir,
    Terlambat: r.terlambat,
    Sakit: r.sakit,
    Izin: r.izin,
    Alpa: r.alpa,
    Dispensasi: r.dispensasi,
    'Persentase (%)': Number(r.percentage.toFixed(2)),
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Presensi');
  XLSX.writeFile(wb, params.fileName ?? `Rekap_Presensi_${Date.now()}.xlsx`);
}

export function exportStudentsToExcel(
  students: Student[],
  classMap: Map<string, string>,
  deptMap: Map<string, string>
): void {
  const rows = students.map((s, idx) => ({
    No: idx + 1,
    NIS: s.nis,
    NISN: s.nisn,
    'Nama Lengkap': s.fullName,
    'Jenis Kelamin': s.gender,
    Kelas: classMap.get(s.classId) ?? s.classId,
    Jurusan: deptMap.get(s.departmentId) ?? s.departmentId,
    'Tempat Lahir': s.birthPlace,
    'Tanggal Lahir': s.birthDate,
    Alamat: s.address,
    'Nama Orang Tua/Wali': s.parentName,
    'No. HP Wali': s.parentPhone,
    'Tahun Masuk': s.entryYear,
    'Status Aktif': s.isActive ? 'Aktif' : 'Nonaktif',
    'Registrasi Wajah': s.faceRegistered ? 'Terdaftar' : 'Belum',
    'Persetujuan Biometrik Wali': s.parentConsent ? 'Disetujui' : 'Belum',
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Data Siswa');
  XLSX.writeFile(wb, `Data_Siswa_SMK_AsSyafiiyah.xlsx`);
}

export function downloadStudentImportTemplate(): void {
  const sample = [
    {
      NIS: '26271001',
      NISN: '0091234567',
      'Nama Lengkap': 'Contoh Nama Siswa',
      'Jenis Kelamin': 'L',
      Kelas: 'XI RPL 1',
      Jurusan: 'RPL',
      'Tempat Lahir': 'Jakarta',
      'Tanggal Lahir': '2009-04-12',
      Alamat: 'Jl. Pendidikan No. 1',
      'Nama Orang Tua/Wali': 'Bapak Ahmad',
      'No. HP Wali': '081234567890',
      'Tahun Masuk': 2026,
      'Persetujuan Wali (YA/TIDAK)': 'YA',
    },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sample);
  XLSX.utils.book_append_sheet(wb, ws, 'Template Import');
  XLSX.writeFile(wb, 'Template_Import_Siswa_SMART_PRESENSI.xlsx');
}

export async function parseStudentsExcelFile(
  file: File
): Promise<
  Array<{
    nis: string;
    nisn: string;
    fullName: string;
    gender: 'L' | 'P';
    className: string;
    departmentCode: string;
    birthPlace: string;
    birthDate: string;
    address: string;
    parentName: string;
    parentPhone: string;
    entryYear: number;
    parentConsent: boolean;
  }>
> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

  return rawRows.map((row) => ({
    nis: String(row['NIS'] ?? row['nis'] ?? '').trim(),
    nisn: String(row['NISN'] ?? row['nisn'] ?? '').trim(),
    fullName: String(row['Nama Lengkap'] ?? row['fullName'] ?? '').trim(),
    gender: String(row['Jenis Kelamin'] ?? row['gender'] ?? 'L').toUpperCase() === 'P' ? 'P' : 'L',
    className: String(row['Kelas'] ?? row['className'] ?? '').trim(),
    departmentCode: String(row['Jurusan'] ?? row['departmentCode'] ?? '').trim(),
    birthPlace: String(row['Tempat Lahir'] ?? row['birthPlace'] ?? '').trim(),
    birthDate: String(row['Tanggal Lahir'] ?? row['birthDate'] ?? '').trim(),
    address: String(row['Alamat'] ?? row['address'] ?? '').trim(),
    parentName: String(row['Nama Orang Tua/Wali'] ?? row['parentName'] ?? '').trim(),
    parentPhone: String(row['No. HP Wali'] ?? row['parentPhone'] ?? '').trim(),
    entryYear: Number(row['Tahun Masuk'] ?? row['entryYear'] ?? new Date().getFullYear()),
    parentConsent:
      String(row['Persetujuan Wali (YA/TIDAK)'] ?? 'YA').trim().toUpperCase() === 'YA',
  }));
}
