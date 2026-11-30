import fs from 'node:fs';
import path from 'node:path';
import type {
  AbsenceRequest,
  AcademicCalendarEvent,
  AcademicYear,
  AppNotification,
  AttendanceRecord,
  AttendanceSession,
  AttendanceSettings,
  AuditLog,
  Department,
  SchoolClass,
  Student,
  Teacher,
  TeachingSchedule,
  UserAccount,
  WaliKelasNote,
} from '../src/types/index.ts';
import { type EncryptedBiometricPayload, generateId, hashPassword } from './crypto.ts';
import {
  fetchUsersFromPostgres,
  getPostgresStorageState,
  initPostgresStorage,
  schedulePostgresSync,
} from './postgres.ts';
import { addDaysToDateString, getDayOfWeekFromDateString, getJakartaNowParts } from './time.ts';

export interface StoredUser extends UserAccount {
  passwordHash: string;
}

export interface StoredFaceTemplate {
  id: string;
  studentId: string;
  encryptedEmbedding: EncryptedBiometricPayload;
  sampleCount: number;
  qualityAverage: number;
  modelVersion: string;
  registeredByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseSchema {
  users: StoredUser[];
  students: Student[];
  teachers: Teacher[];
  classes: SchoolClass[];
  departments: Department[];
  academic_years: AcademicYear[];
  academic_calendars: AcademicCalendarEvent[];
  attendance_settings: AttendanceSettings;
  attendance_sessions: AttendanceSession[];
  attendances: AttendanceRecord[];
  face_templates: StoredFaceTemplate[];
  absence_requests: AbsenceRequest[];
  wali_kelas_notes: WaliKelasNote[];
  notifications: AppNotification[];
  audit_logs: AuditLog[];
  teaching_schedules: TeachingSchedule[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'smart_presensi_db.json');

function createInitialDatabase(): DatabaseSchema {
  const now = getJakartaNowParts().iso;
  const yearId = 'ay_2026_2027';
  const sessionId = 'sess_pagi';

  return {
    users: [],
    students: [],
    teachers: [],
    classes: [],
    departments: [],
    academic_years: [
      {
        id: yearId,
        name: '2026/2027',
        activeSemester: 'GANJIL',
        startDate: '2026-07-13',
        endDate: '2027-06-25',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    academic_calendars: [],
    attendance_settings: {
      id: 'default_settings',
      schoolName: "SMK As-Syafi'iyah",
      startTime: '06:00',
      onTimeLimit: '07:00',
      lateLimit: '08:30',
      closeTime: '11:00',
      checkOutStartTime: '12:00',
      checkOutEndTime: '18:00',
      effectiveDays: [1, 2, 3, 4, 5],
      lateToleranceMinutes: 10,
      lowAttendanceThreshold: 85,
      faceMatchThreshold: 0.48,
      livenessRequired: true,
      biometricRetentionDays: 365,
      whatsappGatewayEnabled: false,
      whatsappWebhookUrl: '',
      privacyNoticeVersion: 'UU-PDP-27-2022-v1',
      updatedAt: now,
    },
    attendance_sessions: [
      {
        id: sessionId,
        name: 'Presensi Masuk Pagi',
        academicYearId: yearId,
        startTime: '06:00',
        onTimeLimit: '07:00',
        lateLimit: '08:30',
        closeTime: '11:00',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    attendances: [],
    face_templates: [],
    absence_requests: [],
    wali_kelas_notes: [],
    notifications: [],
    audit_logs: [],
    teaching_schedules: [],
  };
}

let dbCache: DatabaseSchema | null = null;

export async function initDatabase(): Promise<void> {
  const defaults = createInitialDatabase();
  const pgLoaded = await initPostgresStorage(defaults);
  if (pgLoaded) {
    dbCache = pgLoaded;
    return;
  }
  getDb();
}

export async function syncUsersFromPostgresIfAvailable(): Promise<void> {
  const freshUsers = await fetchUsersFromPostgres();
  if (freshUsers) {
    const db = getDb();
    db.users = freshUsers;
  }
}

export function getStorageStatus(): {
  storageMode: 'SUPABASE_POSTGRESQL' | 'SERVER_LOCAL_JSON';
  postgresConfigured: boolean;
  postgresConnected: boolean;
  postgresHostSummary: string | null;
  postgresErrorSummary: string | null;
} {
  const pgState = getPostgresStorageState();
  return {
    storageMode: pgState.connected ? 'SUPABASE_POSTGRESQL' : 'SERVER_LOCAL_JSON',
    postgresConfigured: pgState.configured,
    postgresConnected: pgState.connected,
    postgresHostSummary: pgState.hostSummary,
    postgresErrorSummary: pgState.errorSummary,
  };
}

export function getDb(): DatabaseSchema {
  if (dbCache) return dbCache;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialDatabase();
    saveDb(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseSchema;
    if (parsed.attendance_settings) {
      if (!parsed.attendance_settings.checkOutStartTime) {
        parsed.attendance_settings.checkOutStartTime = '12:00';
      }
      if (!parsed.attendance_settings.checkOutEndTime) {
        parsed.attendance_settings.checkOutEndTime = '18:00';
      }
    }
    if (Array.isArray(parsed.attendances)) {
      for (const att of parsed.attendances) {
        if (att.checkOutTime === undefined) {
          att.checkOutTime = null;
        }
      }
    }
    dbCache = parsed;
    return dbCache;
  } catch {
    const fallback = createInitialDatabase();
    saveDb(fallback);
    return fallback;
  }
}

export function saveDb(nextDb?: DatabaseSchema): void {
  const target = nextDb ?? dbCache;
  if (!target) return;
  dbCache = target;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(target, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
  schedulePostgresSync(target);
}

export function resetAndLoadStarterSchoolData(actor: {
  userId: string;
  userName: string;
}): { summary: string } {
  const db = getDb();
  const nowParts = getJakartaNowParts();
  const now = nowParts.iso;
  const today = nowParts.date;

  const yearId = db.academic_years.find((y) => y.isActive)?.id ?? 'ay_2026_2027';
  const sessionId = db.attendance_sessions.find((s) => s.isActive)?.id ?? 'sess_pagi';

  if (db.departments.length === 0) {
    db.departments.push(
      {
        id: 'dept_rpl',
        code: 'RPL',
        name: 'Rekayasa Perangkat Lunak',
        description: 'Kompetensi Keahlian Pengembangan Perangkat Lunak & Gim',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'dept_tkj',
        code: 'TKJ',
        name: 'Teknik Komputer dan Jaringan',
        description: 'Kompetensi Keahlian Infrastruktur Jaringan & Keamanan Siber',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'dept_akl',
        code: 'AKL',
        name: 'Akuntansi dan Keuangan Lembaga',
        description: 'Kompetensi Keahlian Akuntansi Digital & Keuangan',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }
    );
  }

  if (db.teachers.length === 0) {
    db.teachers.push(
      {
        id: 'tch_piket_1',
        nipOrNuptk: '198804122015031002',
        name: 'Ahmad Fauzi, S.Pd.',
        email: 'piket@smkassyafiiyah.sch.id',
        phone: '081280001101',
        role: 'PETUGAS_PIKET',
        assignedClassId: null,
        subject: 'Koordinator Ketertiban & Piket',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tch_wali_rpl',
        nipOrNuptk: '199107192019032005',
        name: 'Siti Rahmawati, S.Kom.',
        email: 'wali.rpl@smkassyafiiyah.sch.id',
        phone: '081280001102',
        role: 'WALI_KELAS',
        assignedClassId: 'cls_xi_rpl_1',
        subject: 'Pemrograman Web & Perangkat Bergerak',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tch_wali_tkj',
        nipOrNuptk: '198911032018031004',
        name: 'Hendra Wijaya, S.T.',
        email: 'wali.tkj@smkassyafiiyah.sch.id',
        phone: '081280001103',
        role: 'WALI_KELAS',
        assignedClassId: 'cls_xi_tkj_1',
        subject: 'Administrasi Infrastruktur Jaringan',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'tch_guru_1',
        nipOrNuptk: '199302252020122008',
        name: 'Nurul Hidayah, M.Pd.',
        email: 'guru@smkassyafiiyah.sch.id',
        phone: '081280001104',
        role: 'GURU',
        assignedClassId: null,
        subject: 'Matematika Terapan',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }
    );
  }

  if (db.classes.length === 0) {
    db.classes.push(
      {
        id: 'cls_x_rpl_1',
        name: 'X RPL 1',
        gradeLevel: 'X',
        departmentId: 'dept_rpl',
        waliKelasTeacherId: null,
        academicYearId: yearId,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'cls_xi_rpl_1',
        name: 'XI RPL 1',
        gradeLevel: 'XI',
        departmentId: 'dept_rpl',
        waliKelasTeacherId: 'tch_wali_rpl',
        academicYearId: yearId,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'cls_xi_tkj_1',
        name: 'XI TKJ 1',
        gradeLevel: 'XI',
        departmentId: 'dept_tkj',
        waliKelasTeacherId: 'tch_wali_tkj',
        academicYearId: yearId,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'cls_xii_akl_1',
        name: 'XII AKL 1',
        gradeLevel: 'XII',
        departmentId: 'dept_akl',
        waliKelasTeacherId: null,
        academicYearId: yearId,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }
    );
  }

  if (db.teaching_schedules.length === 0) {
    db.teaching_schedules.push(
      {
        id: 'sch_1',
        teacherId: 'tch_guru_1',
        classId: 'cls_xi_rpl_1',
        academicYearId: yearId,
        dayOfWeek: nowParts.dayOfWeek <= 5 ? nowParts.dayOfWeek : 1,
        startTime: '07:15',
        endTime: '08:45',
        subject: 'Matematika Terapan',
        room: 'Lab Komputer 1',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'sch_2',
        teacherId: 'tch_guru_1',
        classId: 'cls_xi_tkj_1',
        academicYearId: yearId,
        dayOfWeek: nowParts.dayOfWeek <= 5 ? nowParts.dayOfWeek : 2,
        startTime: '09:00',
        endTime: '10:30',
        subject: 'Matematika Terapan',
        room: 'Ruang Teori 04',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'sch_3',
        teacherId: 'tch_wali_rpl',
        classId: 'cls_xi_rpl_1',
        academicYearId: yearId,
        dayOfWeek: nowParts.dayOfWeek <= 5 ? nowParts.dayOfWeek : 1,
        startTime: '09:00',
        endTime: '11:30',
        subject: 'Pemrograman Web & Perangkat Bergerak',
        room: 'Lab RPL Utama',
        createdAt: now,
        updatedAt: now,
      }
    );
  }

  if (db.students.length === 0) {
    const enrolledAt = addDaysToDateString(today, -30);
    const seedStudents: Array<{
      id: string;
      nis: string;
      nisn: string;
      fullName: string;
      gender: 'L' | 'P';
      classId: string;
      departmentId: string;
      parentName: string;
    }> = [
      {
        id: 'stu_001',
        nis: '25261001',
        nisn: '0089123401',
        fullName: 'Muhammad Rizky Pratama',
        gender: 'L',
        classId: 'cls_xi_rpl_1',
        departmentId: 'dept_rpl',
        parentName: 'H. Sudirman Pratama',
      },
      {
        id: 'stu_002',
        nis: '25261002',
        nisn: '0089123402',
        fullName: 'Aisyah Putri Azzahra',
        gender: 'P',
        classId: 'cls_xi_rpl_1',
        departmentId: 'dept_rpl',
        parentName: 'Ibu Fatimah Zahra',
      },
      {
        id: 'stu_003',
        nis: '25261003',
        nisn: '0089123403',
        fullName: 'Fajar Ramadhan Saputra',
        gender: 'L',
        classId: 'cls_xi_rpl_1',
        departmentId: 'dept_rpl',
        parentName: 'Bapak Hasan Saputra',
      },
      {
        id: 'stu_004',
        nis: '25261004',
        nisn: '0089123404',
        fullName: 'Nabila Khairunnisa',
        gender: 'P',
        classId: 'cls_xi_rpl_1',
        departmentId: 'dept_rpl',
        parentName: 'Ibu Dewi Lestari',
      },
      {
        id: 'stu_005',
        nis: '25262001',
        nisn: '0089123501',
        fullName: 'Dimas Aditya Nugroho',
        gender: 'L',
        classId: 'cls_xi_tkj_1',
        departmentId: 'dept_tkj',
        parentName: 'Bapak Agus Nugroho',
      },
      {
        id: 'stu_006',
        nis: '25262002',
        nisn: '0089123502',
        fullName: 'Salsabila Maulida',
        gender: 'P',
        classId: 'cls_xi_tkj_1',
        departmentId: 'dept_tkj',
        parentName: 'Ibu Mariam Maulida',
      },
      {
        id: 'stu_007',
        nis: '25263001',
        nisn: '0089123601',
        fullName: 'Bagas Prakoso',
        gender: 'L',
        classId: 'cls_x_rpl_1',
        departmentId: 'dept_rpl',
        parentName: 'Bapak Teguh Prakoso',
      },
      {
        id: 'stu_008',
        nis: '25264001',
        nisn: '0089123701',
        fullName: 'Rani Puspita Sari',
        gender: 'P',
        classId: 'cls_xii_akl_1',
        departmentId: 'dept_akl',
        parentName: 'Ibu Sri Wahyuni',
      },
    ];

    for (const s of seedStudents) {
      db.students.push({
        id: s.id,
        nis: s.nis,
        nisn: s.nisn,
        fullName: s.fullName,
        gender: s.gender,
        birthPlace: 'Jakarta',
        birthDate: '2009-05-14',
        address: 'Jl. As-Syafi\'iyah No. 18, Jakarta Timur',
        parentName: s.parentName,
        parentPhone: '081388009900',
        departmentId: s.departmentId,
        classId: s.classId,
        entryYear: 2025,
        enrolledAt,
        isActive: true,
        photoUrl: '',
        faceRegistered: false,
        parentConsent: true,
        parentConsentDate: enrolledAt,
        biometricOptOut: false,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Create realistic historical attendance for past 10 effective days (excluding today so live kiosk can be tested!)
    const statuses: Array<'HADIR' | 'TERLAMBAT' | 'SAKIT' | 'IZIN' | 'ALPA'> = [
      'HADIR',
      'HADIR',
      'HADIR',
      'HADIR',
      'HADIR',
      'HADIR',
      'TERLAMBAT',
      'SAKIT',
      'IZIN',
      'ALPA',
    ];
    for (let offset = 1; offset <= 12; offset++) {
      const dStr = addDaysToDateString(today, -offset);
      const dow = getDayOfWeekFromDateString(dStr);
      if (!db.attendance_settings.effectiveDays.includes(dow)) continue;
      for (let i = 0; i < db.students.length; i++) {
        const stu = db.students[i];
        // Give stu_003 lower attendance so low-attendance alert is genuinely testable
        let st: 'HADIR' | 'TERLAMBAT' | 'SAKIT' | 'IZIN' | 'ALPA' = 'HADIR';
        if (stu.id === 'stu_003' && offset % 3 === 0) {
          st = 'ALPA';
        } else if (stu.id === 'stu_003' && offset % 4 === 0) {
          st = 'SAKIT';
        } else {
          st = statuses[(offset + i) % statuses.length];
        }
        db.attendances.push({
          id: generateId('att'),
          studentId: stu.id,
          classId: stu.classId,
          academicYearId: yearId,
          semester: 'GANJIL',
          sessionId,
          date: dStr,
          checkInTime:
            st === 'HADIR' ? '06:42:15' : st === 'TERLAMBAT' ? '07:18:40' : null,
          checkOutTime: st === 'HADIR' || st === 'TERLAMBAT' ? '14:35:00' : null,
          status: st,
          method: st === 'HADIR' || st === 'TERLAMBAT' ? 'FACE_RECOGNITION' : 'MANUAL_PIKET',
          checkOutMethod: st === 'HADIR' || st === 'TERLAMBAT' ? 'FACE_RECOGNITION' : null,
          confidenceScore: st === 'HADIR' || st === 'TERLAMBAT' ? 96 : null,
          checkOutConfidenceScore: st === 'HADIR' || st === 'TERLAMBAT' ? 95 : null,
          livenessVerified: st === 'HADIR' || st === 'TERLAMBAT',
          recordedByUserId: actor.userId,
          notes: st === 'ALPA' ? 'Tanpa keterangan' : '',
          corrections: [],
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }

  db.audit_logs.unshift({
    id: generateId('log'),
    userId: actor.userId,
    userName: actor.userName,
    userRole: 'SUPER_ADMIN',
    action: 'SEED_STARTER_DATA',
    entity: 'system',
    entityId: 'starter_school_data',
    beforeData: null,
    afterData: {
      departments: db.departments.length,
      classes: db.classes.length,
      teachers: db.teachers.length,
      students: db.students.length,
    },
    reason: 'Inisialisasi struktur awal SMK As-Syafi\'iyah',
    timestamp: now,
  });

  saveDb(db);
  return {
    summary: `Berhasil memuat ${db.departments.length} jurusan, ${db.classes.length} kelas, ${db.teachers.length} guru, dan ${db.students.length} siswa awal.`,
  };
}

export function createStaffUserAccount(params: {
  name: string;
  email: string;
  password: string;
  role: 'SUPER_ADMIN' | 'PETUGAS_PIKET' | 'WALI_KELAS' | 'GURU';
  assignedClassId: string | null;
  teacherId: string | null;
}): StoredUser {
  const now = getJakartaNowParts().iso;
  return {
    id: generateId('usr'),
    name: params.name.trim(),
    email: params.email.trim().toLowerCase(),
    role: params.role,
    assignedClassId: params.assignedClassId || null,
    teacherId: params.teacherId || null,
    isActive: true,
    passwordHash: hashPassword(params.password),
    createdAt: now,
    updatedAt: now,
  };
}
