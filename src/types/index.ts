export type UserRole = 'SUPER_ADMIN' | 'PETUGAS_PIKET' | 'WALI_KELAS' | 'GURU';

export type AttendanceStatus =
  | 'HADIR'
  | 'TERLAMBAT'
  | 'SAKIT'
  | 'IZIN'
  | 'ALPA'
  | 'DISPENSASI';

export type GradeLevel = 'X' | 'XI' | 'XII';

export type Gender = 'L' | 'P';

export type AttendanceMode = 'DATANG' | 'PULANG';

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  assignedClassId: string | null;
  teacherId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AcademicYear {
  id: string;
  name: string; // e.g. "2026/2027"
  activeSemester: 'GANJIL' | 'GENAP';
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AcademicCalendarEvent {
  id: string;
  academicYearId: string;
  date: string; // YYYY-MM-DD
  title: string;
  type: 'LIBUR_NASIONAL' | 'LIBUR_SEKOLAH' | 'KEGIATAN_EFEKTIF' | 'UJIAN';
  isEffectiveDay: boolean; // false = holiday (excluded from denominator)
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SchoolClass {
  id: string;
  name: string; // e.g. "XI RPL 1"
  gradeLevel: GradeLevel;
  departmentId: string;
  waliKelasTeacherId: string | null;
  academicYearId: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Teacher {
  id: string;
  nipOrNuptk: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  assignedClassId: string | null;
  subject: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TeachingSchedule {
  id: string;
  teacherId: string;
  classId: string;
  academicYearId: string;
  dayOfWeek: number; // 1 = Senin ... 6 = Sabtu
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  subject: string;
  room: string;
  createdAt: string;
  updatedAt: string;
}

export interface Student {
  id: string;
  nis: string;
  nisn: string;
  fullName: string;
  gender: Gender;
  birthPlace: string;
  birthDate: string;
  address: string;
  parentName: string;
  parentPhone: string;
  departmentId: string;
  classId: string;
  entryYear: number;
  enrolledAt: string; // YYYY-MM-DD (used so days prior to enrollment are excluded from denominator)
  isActive: boolean;
  photoUrl: string;
  faceRegistered: boolean;
  parentConsent: boolean;
  parentConsentDate: string | null;
  biometricOptOut: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceSession {
  id: string;
  name: string; // e.g. "Presensi Masuk Pagi"
  academicYearId: string;
  startTime: string; // "06:00"
  onTimeLimit: string; // "07:00"
  lateLimit: string; // "08:30"
  closeTime: string; // "10:00"
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceSettings {
  id: string;
  schoolName: string;
  startTime: string; // "06:00"
  onTimeLimit: string; // "07:00"
  lateLimit: string; // "08:30"
  closeTime: string; // "11:00"
  checkOutStartTime: string; // "12:00"
  checkOutEndTime: string; // "18:00"
  effectiveDays: number[]; // [1,2,3,4,5] (Senin-Jumat) or [1..6]
  lateToleranceMinutes: number;
  lowAttendanceThreshold: number; // e.g. 85 (%)
  faceMatchThreshold: number; // Euclidean distance threshold e.g. 0.48
  livenessRequired: boolean;
  biometricRetentionDays: number;
  whatsappGatewayEnabled: boolean;
  whatsappWebhookUrl: string;
  privacyNoticeVersion: string;
  updatedAt: string;
}

export interface AttendanceCorrection {
  updatedByUserId: string;
  updatedByName: string;
  updatedAt: string;
  beforeStatus: AttendanceStatus;
  afterStatus: AttendanceStatus;
  reason: string;
}

export interface AttendanceRecord {
  id: string;
  studentId: string;
  classId: string;
  academicYearId: string;
  semester: 'GANJIL' | 'GENAP';
  sessionId: string;
  date: string; // YYYY-MM-DD in Asia/Jakarta
  checkInTime: string | null; // HH:mm:ss in Asia/Jakarta
  checkOutTime: string | null; // HH:mm:ss in Asia/Jakarta
  status: AttendanceStatus;
  method: 'FACE_RECOGNITION' | 'MANUAL_PIKET' | 'ABSENCE_VERIFIED' | 'SYSTEM';
  checkOutMethod?: 'FACE_RECOGNITION' | 'MANUAL_PIKET' | null;
  confidenceScore: number | null; // 0-100
  checkOutConfidenceScore?: number | null; // 0-100
  livenessVerified: boolean;
  recordedByUserId: string | null;
  notes: string;
  corrections: AttendanceCorrection[];
  createdAt: string;
  updatedAt: string;
}

export interface FaceTemplateSummary {
  id: string;
  studentId: string;
  sampleCount: number;
  qualityAverage: number;
  modelVersion: string;
  registeredByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface AbsenceRequest {
  id: string;
  studentId: string;
  classId: string;
  date: string;
  type: 'SAKIT' | 'IZIN' | 'DISPENSASI';
  reason: string;
  attachmentNote: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  submittedByName: string;
  verifiedByUserId: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  verificationNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface WaliKelasNote {
  id: string;
  studentId: string;
  classId: string;
  authorUserId: string;
  authorName: string;
  category: 'PEMBINAAN' | 'PERINGATAN' | 'KONSELING' | 'APRESIASI';
  note: string;
  followUpDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  type:
    | 'FACE_CHECKIN'
    | 'LATE_ALERT'
    | 'ABSENT_ALERT'
    | 'ATTENDANCE_UPDATED'
    | 'LOW_ATTENDANCE';
  title: string;
  message: string;
  targetRoles: UserRole[];
  targetClassId: string | null;
  relatedStudentId: string | null;
  readByUserIds: string[];
  createdAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole | 'SYSTEM';
  action: string;
  entity: string;
  entityId: string;
  beforeData: unknown;
  afterData: unknown;
  reason: string;
  timestamp: string;
}

export interface RecapStudentRow {
  studentId: string;
  nis: string;
  nisn: string;
  fullName: string;
  classId: string;
  className: string;
  departmentName: string;
  hadir: number;
  terlambat: number;
  sakit: number;
  izin: number;
  alpa: number;
  dispensasi: number;
  effectiveDays: number;
  percentage: number;
  isBelowThreshold: boolean;
}

export interface RecapSummary {
  startDate: string;
  endDate: string;
  effectiveDaysInRange: number;
  averagePercentage: number;
  totalHadir: number;
  totalTerlambat: number;
  totalSakit: number;
  totalIzin: number;
  totalAlpa: number;
  totalDispensasi: number;
  rows: RecapStudentRow[];
  dailyTrend: Array<{
    date: string;
    label: string;
    hadir: number;
    terlambat: number;
    sakit: number;
    izin: number;
    alpa: number;
    percentage: number;
  }>;
  classBreakdown: Array<{
    classId: string;
    className: string;
    percentage: number;
    totalStudents: number;
  }>;
}
