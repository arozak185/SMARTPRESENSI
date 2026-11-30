import crypto from 'node:crypto';
import pg from 'pg';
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
  WaliKelasNote,
} from '../src/types/index.ts';
import type { DatabaseSchema, StoredFaceTemplate, StoredUser } from './db.ts';

const { Pool } = pg;

export interface PostgresStorageState {
  configured: boolean;
  connected: boolean;
  hostSummary: string | null;
  errorSummary: string | null;
}

let pool: pg.Pool | null = null;
const lastSyncedHashes = new Map<string, string>();
let syncQueue: Promise<void> = Promise.resolve();

const storageState: PostgresStorageState = {
  configured: false,
  connected: false,
  hostSummary: null,
  errorSummary: null,
};

export function getPostgresStorageState(): PostgresStorageState {
  return { ...storageState };
}

function hashCollection(data: unknown): string {
  return crypto.createHash('sha1').update(JSON.stringify(data)).digest('hex');
}

function sanitizeDbError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('28P01') || msg.toLowerCase().includes('password authentication failed')) {
    return 'Autentikasi password PostgreSQL gagal. Pastikan password benar (tanpa tanda kurung siku [ ] dan karakter khusus seperti # di-encode menjadi %23).';
  }
  if (msg.includes('ENETUNREACH') || msg.includes('EAI_AGAIN') || msg.includes('ENOTFOUND')) {
    return 'Host PostgreSQL tidak terjangkau dari jaringan server. Untuk Supabase, gunakan URI Session Pooler (*.pooler.supabase.com:5432) agar mendukung IPv4.';
  }
  if (msg.includes('ETIMEDOUT') || msg.includes('ECONNREFUSED')) {
    return 'Koneksi ke server PostgreSQL ditolak atau timeout. Periksa port dan status aktif proyek Supabase.';
  }
  return 'Gagal terhubung ke PostgreSQL. Periksa format DATABASE_URL pada Secrets server.';
}

function parseSafeDatabaseUrl(rawUrl: string): {
  valid: boolean;
  reason?: string;
  hostSummary?: string;
  useSsl?: boolean;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === 'MY_DATABASE_URL') {
    return { valid: false };
  }
  if (!trimmed.startsWith('postgresql://') && !trimmed.startsWith('postgres://')) {
    return { valid: false, reason: 'Format DATABASE_URL harus diawali postgresql:// atau postgres://' };
  }
  if (/:\[[^\]]+\]@/.test(trimmed)) {
    return {
      valid: false,
      reason:
        'Password pada DATABASE_URL masih dibungkus tanda kurung siku [ ]. Hapus tanda [ dan ], serta encode karakter # menjadi %23.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (!parsed.hostname) {
      return { valid: false, reason: 'Hostname pada DATABASE_URL tidak ditemukan.' };
    }
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    return {
      valid: true,
      hostSummary: `${parsed.hostname}:${parsed.port || '5432'}`,
      useSsl: !isLocal,
    };
  } catch {
    return {
      valid: false,
      reason:
        'URI DATABASE_URL tidak valid. Jika password mengandung karakter khusus (#, @, /), encode terlebih dahulu (mis. # -> %23).',
    };
  }
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  assigned_class_id TEXT,
  teacher_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academic_years (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  active_semester TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academic_calendars (
  id TEXT PRIMARY KEY,
  academic_year_id TEXT NOT NULL,
  date TEXT NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL,
  is_effective_day BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS classes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  grade_level TEXT NOT NULL,
  department_id TEXT NOT NULL,
  wali_kelas_teacher_id TEXT,
  academic_year_id TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teachers (
  id TEXT PRIMARY KEY,
  nip_or_nuptk TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  assigned_class_id TEXT,
  subject TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teaching_schedules (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  academic_year_id TEXT NOT NULL,
  day_of_week INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  subject TEXT NOT NULL,
  room TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  nis TEXT NOT NULL UNIQUE,
  nisn TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL,
  gender TEXT NOT NULL,
  birth_place TEXT NOT NULL DEFAULT '',
  birth_date TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  parent_name TEXT NOT NULL DEFAULT '',
  parent_phone TEXT NOT NULL DEFAULT '',
  department_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  entry_year INTEGER NOT NULL,
  enrolled_at TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  photo_url TEXT NOT NULL DEFAULT '',
  face_registered BOOLEAN NOT NULL DEFAULT FALSE,
  parent_consent BOOLEAN NOT NULL DEFAULT FALSE,
  parent_consent_date TEXT,
  biometric_opt_out BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_settings (
  id TEXT PRIMARY KEY,
  school_name TEXT NOT NULL,
  start_time TEXT NOT NULL,
  on_time_limit TEXT NOT NULL,
  late_limit TEXT NOT NULL,
  close_time TEXT NOT NULL,
  check_out_start_time TEXT NOT NULL DEFAULT '12:00',
  check_out_end_time TEXT NOT NULL DEFAULT '18:00',
  effective_days JSONB NOT NULL,
  late_tolerance_minutes INTEGER NOT NULL,
  low_attendance_threshold INTEGER NOT NULL,
  face_match_threshold DOUBLE PRECISION NOT NULL,
  liveness_required BOOLEAN NOT NULL,
  biometric_retention_days INTEGER NOT NULL,
  whatsapp_gateway_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_webhook_url TEXT NOT NULL DEFAULT '',
  privacy_notice_version TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_sessions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  academic_year_id TEXT NOT NULL,
  start_time TEXT NOT NULL,
  on_time_limit TEXT NOT NULL,
  late_limit TEXT NOT NULL,
  close_time TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendances (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  academic_year_id TEXT NOT NULL,
  semester TEXT NOT NULL,
  session_id TEXT NOT NULL,
  date TEXT NOT NULL,
  check_in_time TEXT,
  check_out_time TEXT,
  status TEXT NOT NULL,
  method TEXT NOT NULL,
  check_out_method TEXT,
  confidence_score DOUBLE PRECISION,
  check_out_confidence_score DOUBLE PRECISION,
  liveness_verified BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_by_user_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  corrections JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attendances_date_class ON attendances (date, class_id);
CREATE INDEX IF NOT EXISTS idx_attendances_student_date ON attendances (student_id, date);

CREATE TABLE IF NOT EXISTS face_templates (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL UNIQUE,
  encrypted_embedding JSONB NOT NULL,
  sample_count INTEGER NOT NULL,
  quality_average DOUBLE PRECISION NOT NULL,
  model_version TEXT NOT NULL,
  registered_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS absence_requests (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  date TEXT NOT NULL,
  type TEXT NOT NULL,
  reason TEXT NOT NULL,
  attachment_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  submitted_by_name TEXT NOT NULL,
  verified_by_user_id TEXT,
  verified_by_name TEXT,
  verified_at TEXT,
  verification_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wali_kelas_notes (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  author_user_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  category TEXT NOT NULL,
  note TEXT NOT NULL,
  follow_up_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target_roles JSONB NOT NULL,
  target_class_id TEXT,
  related_student_id TEXT,
  read_by_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before_data JSONB,
  after_data JSONB,
  reason TEXT NOT NULL DEFAULT '',
  timestamp TEXT NOT NULL
);
`;

async function loadSchemaFromPostgres(client: pg.PoolClient, defaults: DatabaseSchema): Promise<DatabaseSchema> {
  const [
    usersRes,
    deptsRes,
    yearsRes,
    calRes,
    classesRes,
    teachersRes,
    schedRes,
    studentsRes,
    settingsRes,
    sessionsRes,
    attRes,
    tplRes,
    absRes,
    notesRes,
    notifRes,
    logsRes,
  ] = await Promise.all([
    client.query('SELECT * FROM users ORDER BY created_at ASC'),
    client.query('SELECT * FROM departments ORDER BY code ASC'),
    client.query('SELECT * FROM academic_years ORDER BY start_date DESC'),
    client.query('SELECT * FROM academic_calendars ORDER BY date ASC'),
    client.query('SELECT * FROM classes ORDER BY name ASC'),
    client.query('SELECT * FROM teachers ORDER BY name ASC'),
    client.query('SELECT * FROM teaching_schedules ORDER BY day_of_week ASC, start_time ASC'),
    client.query('SELECT * FROM students ORDER BY full_name ASC'),
    client.query('SELECT * FROM attendance_settings LIMIT 1'),
    client.query('SELECT * FROM attendance_sessions ORDER BY created_at ASC'),
    client.query('SELECT * FROM attendances ORDER BY updated_at DESC'),
    client.query('SELECT * FROM face_templates'),
    client.query('SELECT * FROM absence_requests ORDER BY created_at DESC'),
    client.query('SELECT * FROM wali_kelas_notes ORDER BY created_at DESC'),
    client.query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 500'),
    client.query('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 2000'),
  ]);

  const users: StoredUser[] = usersRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    assignedClassId: r.assigned_class_id,
    teacherId: r.teacher_id,
    isActive: r.is_active,
    passwordHash: r.password_hash,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const departments: Department[] = deptsRes.rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    isActive: r.is_active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const academic_years: AcademicYear[] =
    yearsRes.rows.length > 0
      ? yearsRes.rows.map((r) => ({
          id: r.id,
          name: r.name,
          activeSemester: r.active_semester,
          startDate: r.start_date,
          endDate: r.end_date,
          isActive: r.is_active,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }))
      : defaults.academic_years;

  const academic_calendars: AcademicCalendarEvent[] = calRes.rows.map((r) => ({
    id: r.id,
    academicYearId: r.academic_year_id,
    date: r.date,
    title: r.title,
    type: r.type,
    isEffectiveDay: r.is_effective_day,
    notes: r.notes,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const classes: SchoolClass[] = classesRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    gradeLevel: r.grade_level,
    departmentId: r.department_id,
    waliKelasTeacherId: r.wali_kelas_teacher_id,
    academicYearId: r.academic_year_id,
    isActive: r.is_active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const teachers: Teacher[] = teachersRes.rows.map((r) => ({
    id: r.id,
    nipOrNuptk: r.nip_or_nuptk,
    name: r.name,
    email: r.email,
    phone: r.phone,
    role: r.role,
    assignedClassId: r.assigned_class_id,
    subject: r.subject,
    isActive: r.is_active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const teaching_schedules: TeachingSchedule[] = schedRes.rows.map((r) => ({
    id: r.id,
    teacherId: r.teacher_id,
    classId: r.class_id,
    academicYearId: r.academic_year_id,
    dayOfWeek: r.day_of_week,
    startTime: r.start_time,
    endTime: r.end_time,
    subject: r.subject,
    room: r.room,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const students: Student[] = studentsRes.rows.map((r) => ({
    id: r.id,
    nis: r.nis,
    nisn: r.nisn,
    fullName: r.full_name,
    gender: r.gender,
    birthPlace: r.birth_place,
    birthDate: r.birth_date,
    address: r.address,
    parentName: r.parent_name,
    parentPhone: r.parent_phone,
    departmentId: r.department_id,
    classId: r.class_id,
    entryYear: r.entry_year,
    enrolledAt: r.enrolled_at,
    isActive: r.is_active,
    photoUrl: r.photo_url,
    faceRegistered: r.face_registered,
    parentConsent: r.parent_consent,
    parentConsentDate: r.parent_consent_date,
    biometricOptOut: r.biometric_opt_out,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const sRow = settingsRes.rows[0];
  const attendance_settings: AttendanceSettings = sRow
    ? {
        id: sRow.id,
        schoolName: sRow.school_name,
        startTime: sRow.start_time,
        onTimeLimit: sRow.on_time_limit,
        lateLimit: sRow.late_limit,
        closeTime: sRow.close_time,
        checkOutStartTime: sRow.check_out_start_time ?? '12:00',
        checkOutEndTime: sRow.check_out_end_time ?? '18:00',
        effectiveDays: sRow.effective_days,
        lateToleranceMinutes: sRow.late_tolerance_minutes,
        lowAttendanceThreshold: sRow.low_attendance_threshold,
        faceMatchThreshold: sRow.face_match_threshold,
        livenessRequired: sRow.liveness_required,
        biometricRetentionDays: sRow.biometric_retention_days,
        whatsappGatewayEnabled: sRow.whatsapp_gateway_enabled,
        whatsappWebhookUrl: sRow.whatsapp_webhook_url,
        privacyNoticeVersion: sRow.privacy_notice_version,
        updatedAt: sRow.updated_at,
      }
    : defaults.attendance_settings;

  const attendance_sessions: AttendanceSession[] =
    sessionsRes.rows.length > 0
      ? sessionsRes.rows.map((r) => ({
          id: r.id,
          name: r.name,
          academicYearId: r.academic_year_id,
          startTime: r.start_time,
          onTimeLimit: r.on_time_limit,
          lateLimit: r.late_limit,
          closeTime: r.close_time,
          isActive: r.is_active,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }))
      : defaults.attendance_sessions;

  const attendances: AttendanceRecord[] = attRes.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    classId: r.class_id,
    academicYearId: r.academic_year_id,
    semester: r.semester,
    sessionId: r.session_id,
    date: r.date,
    checkInTime: r.check_in_time,
    checkOutTime: r.check_out_time ?? null,
    status: r.status,
    method: r.method,
    checkOutMethod: r.check_out_method ?? null,
    confidenceScore: r.confidence_score,
    checkOutConfidenceScore: r.check_out_confidence_score ?? null,
    livenessVerified: r.liveness_verified,
    recordedByUserId: r.recorded_by_user_id,
    notes: r.notes,
    corrections: r.corrections ?? [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const face_templates: StoredFaceTemplate[] = tplRes.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    encryptedEmbedding: r.encrypted_embedding,
    sampleCount: r.sample_count,
    qualityAverage: r.quality_average,
    modelVersion: r.model_version,
    registeredByUserId: r.registered_by_user_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const absence_requests: AbsenceRequest[] = absRes.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    classId: r.class_id,
    date: r.date,
    type: r.type,
    reason: r.reason,
    attachmentNote: r.attachment_note,
    status: r.status,
    submittedByName: r.submitted_by_name,
    verifiedByUserId: r.verified_by_user_id,
    verifiedByName: r.verified_by_name,
    verifiedAt: r.verified_at,
    verificationNote: r.verification_note,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const wali_kelas_notes: WaliKelasNote[] = notesRes.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    classId: r.class_id,
    authorUserId: r.author_user_id,
    authorName: r.author_name,
    category: r.category,
    note: r.note,
    followUpDate: r.follow_up_date,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const notifications: AppNotification[] = notifRes.rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    message: r.message,
    targetRoles: r.target_roles ?? [],
    targetClassId: r.target_class_id,
    relatedStudentId: r.related_student_id,
    readByUserIds: r.read_by_user_ids ?? [],
    createdAt: r.created_at,
  }));

  const audit_logs: AuditLog[] = logsRes.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userName: r.user_name,
    userRole: r.user_role,
    action: r.action,
    entity: r.entity,
    entityId: r.entity_id,
    beforeData: r.before_data,
    afterData: r.after_data,
    reason: r.reason,
    timestamp: r.timestamp,
  }));

  const loadedSchema: DatabaseSchema = {
    users,
    students,
    teachers,
    classes,
    departments,
    academic_years,
    academic_calendars,
    attendance_settings,
    attendance_sessions,
    attendances,
    face_templates,
    absence_requests,
    wali_kelas_notes,
    notifications,
    audit_logs,
    teaching_schedules,
  };

  if (settingsRes.rows.length > 0) {
    // Prime sync hashes so normal boot performs zero unnecessary writes
    lastSyncedHashes.set('users', hashCollection(loadedSchema.users));
    lastSyncedHashes.set('departments', hashCollection(loadedSchema.departments));
    lastSyncedHashes.set('academic_years', hashCollection(loadedSchema.academic_years));
    lastSyncedHashes.set('academic_calendars', hashCollection(loadedSchema.academic_calendars));
    lastSyncedHashes.set('classes', hashCollection(loadedSchema.classes));
    lastSyncedHashes.set('teachers', hashCollection(loadedSchema.teachers));
    lastSyncedHashes.set('teaching_schedules', hashCollection(loadedSchema.teaching_schedules));
    lastSyncedHashes.set('students', hashCollection(loadedSchema.students));
    lastSyncedHashes.set('attendance_settings', hashCollection(loadedSchema.attendance_settings));
    lastSyncedHashes.set('attendance_sessions', hashCollection(loadedSchema.attendance_sessions));
    lastSyncedHashes.set('attendances', hashCollection(loadedSchema.attendances));
    lastSyncedHashes.set('face_templates', hashCollection(loadedSchema.face_templates));
    lastSyncedHashes.set('absence_requests', hashCollection(loadedSchema.absence_requests));
    lastSyncedHashes.set('wali_kelas_notes', hashCollection(loadedSchema.wali_kelas_notes));
    lastSyncedHashes.set('notifications', hashCollection(loadedSchema.notifications));
    lastSyncedHashes.set('audit_logs', hashCollection(loadedSchema.audit_logs));
  }

  return loadedSchema;
}

async function deleteMissingIds(client: pg.PoolClient, table: string, ids: string[]): Promise<void> {
  if (ids.length === 0) {
    await client.query(`DELETE FROM ${table}`);
    return;
  }
  await client.query(`DELETE FROM ${table} WHERE NOT (id = ANY($1::text[]))`, [ids]);
}

async function persistChangedCollections(client: pg.PoolClient, db: DatabaseSchema, forceAll = false): Promise<void> {
  const shouldSync = (key: string, value: unknown): boolean => {
    const nextHash = hashCollection(value);
    if (!forceAll && lastSyncedHashes.get(key) === nextHash) return false;
    lastSyncedHashes.set(key, nextHash);
    return true;
  };

  if (shouldSync('users', db.users)) {
    await deleteMissingIds(client, 'users', db.users.map((u) => u.id));
    for (const u of db.users) {
      await client.query(
        `INSERT INTO users (id, name, email, role, assigned_class_id, teacher_id, is_active, password_hash, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (id) DO UPDATE SET
           name=EXCLUDED.name, email=EXCLUDED.email, role=EXCLUDED.role,
           assigned_class_id=EXCLUDED.assigned_class_id, teacher_id=EXCLUDED.teacher_id,
           is_active=EXCLUDED.is_active, password_hash=EXCLUDED.password_hash, updated_at=EXCLUDED.updated_at`,
        [u.id, u.name, u.email, u.role, u.assignedClassId, u.teacherId, u.isActive, u.passwordHash, u.createdAt, u.updatedAt]
      );
    }
  }

  if (shouldSync('departments', db.departments)) {
    await deleteMissingIds(client, 'departments', db.departments.map((d) => d.id));
    for (const d of db.departments) {
      await client.query(
        `INSERT INTO departments (id, code, name, description, is_active, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET
           code=EXCLUDED.code, name=EXCLUDED.name, description=EXCLUDED.description,
           is_active=EXCLUDED.is_active, updated_at=EXCLUDED.updated_at`,
        [d.id, d.code, d.name, d.description, d.isActive, d.createdAt, d.updatedAt]
      );
    }
  }

  if (shouldSync('academic_years', db.academic_years)) {
    await deleteMissingIds(client, 'academic_years', db.academic_years.map((y) => y.id));
    for (const y of db.academic_years) {
      await client.query(
        `INSERT INTO academic_years (id, name, active_semester, start_date, end_date, is_active, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET
           name=EXCLUDED.name, active_semester=EXCLUDED.active_semester, start_date=EXCLUDED.start_date,
           end_date=EXCLUDED.end_date, is_active=EXCLUDED.is_active, updated_at=EXCLUDED.updated_at`,
        [y.id, y.name, y.activeSemester, y.startDate, y.endDate, y.isActive, y.createdAt, y.updatedAt]
      );
    }
  }

  if (shouldSync('academic_calendars', db.academic_calendars)) {
    await deleteMissingIds(client, 'academic_calendars', db.academic_calendars.map((c) => c.id));
    for (const c of db.academic_calendars) {
      await client.query(
        `INSERT INTO academic_calendars (id, academic_year_id, date, title, type, is_effective_day, notes, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET
           academic_year_id=EXCLUDED.academic_year_id, date=EXCLUDED.date, title=EXCLUDED.title,
           type=EXCLUDED.type, is_effective_day=EXCLUDED.is_effective_day, notes=EXCLUDED.notes, updated_at=EXCLUDED.updated_at`,
        [c.id, c.academicYearId, c.date, c.title, c.type, c.isEffectiveDay, c.notes, c.createdAt, c.updatedAt]
      );
    }
  }

  if (shouldSync('classes', db.classes)) {
    await deleteMissingIds(client, 'classes', db.classes.map((c) => c.id));
    for (const c of db.classes) {
      await client.query(
        `INSERT INTO classes (id, name, grade_level, department_id, wali_kelas_teacher_id, academic_year_id, is_active, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET
           name=EXCLUDED.name, grade_level=EXCLUDED.grade_level, department_id=EXCLUDED.department_id,
           wali_kelas_teacher_id=EXCLUDED.wali_kelas_teacher_id, academic_year_id=EXCLUDED.academic_year_id,
           is_active=EXCLUDED.is_active, updated_at=EXCLUDED.updated_at`,
        [c.id, c.name, c.gradeLevel, c.departmentId, c.waliKelasTeacherId, c.academicYearId, c.isActive, c.createdAt, c.updatedAt]
      );
    }
  }

  if (shouldSync('teachers', db.teachers)) {
    await deleteMissingIds(client, 'teachers', db.teachers.map((t) => t.id));
    for (const t of db.teachers) {
      await client.query(
        `INSERT INTO teachers (id, nip_or_nuptk, name, email, phone, role, assigned_class_id, subject, is_active, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET
           nip_or_nuptk=EXCLUDED.nip_or_nuptk, name=EXCLUDED.name, email=EXCLUDED.email, phone=EXCLUDED.phone,
           role=EXCLUDED.role, assigned_class_id=EXCLUDED.assigned_class_id, subject=EXCLUDED.subject,
           is_active=EXCLUDED.is_active, updated_at=EXCLUDED.updated_at`,
        [t.id, t.nipOrNuptk, t.name, t.email, t.phone, t.role, t.assignedClassId, t.subject, t.isActive, t.createdAt, t.updatedAt]
      );
    }
  }

  if (shouldSync('teaching_schedules', db.teaching_schedules)) {
    await deleteMissingIds(client, 'teaching_schedules', db.teaching_schedules.map((s) => s.id));
    for (const s of db.teaching_schedules) {
      await client.query(
        `INSERT INTO teaching_schedules (id, teacher_id, class_id, academic_year_id, day_of_week, start_time, end_time, subject, room, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET
           teacher_id=EXCLUDED.teacher_id, class_id=EXCLUDED.class_id, academic_year_id=EXCLUDED.academic_year_id,
           day_of_week=EXCLUDED.day_of_week, start_time=EXCLUDED.start_time, end_time=EXCLUDED.end_time,
           subject=EXCLUDED.subject, room=EXCLUDED.room, updated_at=EXCLUDED.updated_at`,
        [s.id, s.teacherId, s.classId, s.academicYearId, s.dayOfWeek, s.startTime, s.endTime, s.subject, s.room, s.createdAt, s.updatedAt]
      );
    }
  }

  if (shouldSync('students', db.students)) {
    await deleteMissingIds(client, 'students', db.students.map((s) => s.id));
    for (const s of db.students) {
      await client.query(
        `INSERT INTO students (id, nis, nisn, full_name, gender, birth_place, birth_date, address, parent_name, parent_phone, department_id, class_id, entry_year, enrolled_at, is_active, photo_url, face_registered, parent_consent, parent_consent_date, biometric_opt_out, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
         ON CONFLICT (id) DO UPDATE SET
           nis=EXCLUDED.nis, nisn=EXCLUDED.nisn, full_name=EXCLUDED.full_name, gender=EXCLUDED.gender,
           birth_place=EXCLUDED.birth_place, birth_date=EXCLUDED.birth_date, address=EXCLUDED.address,
           parent_name=EXCLUDED.parent_name, parent_phone=EXCLUDED.parent_phone, department_id=EXCLUDED.department_id,
           class_id=EXCLUDED.class_id, entry_year=EXCLUDED.entry_year, enrolled_at=EXCLUDED.enrolled_at,
           is_active=EXCLUDED.is_active, photo_url=EXCLUDED.photo_url, face_registered=EXCLUDED.face_registered,
           parent_consent=EXCLUDED.parent_consent, parent_consent_date=EXCLUDED.parent_consent_date,
           biometric_opt_out=EXCLUDED.biometric_opt_out, updated_at=EXCLUDED.updated_at`,
        [
          s.id, s.nis, s.nisn, s.fullName, s.gender, s.birthPlace, s.birthDate, s.address,
          s.parentName, s.parentPhone, s.departmentId, s.classId, s.entryYear, s.enrolledAt,
          s.isActive, s.photoUrl, s.faceRegistered, s.parentConsent, s.parentConsentDate,
          s.biometricOptOut, s.createdAt, s.updatedAt,
        ]
      );
    }
  }

  if (shouldSync('attendance_settings', db.attendance_settings)) {
    const st = db.attendance_settings;
    await client.query(
      `INSERT INTO attendance_settings (id, school_name, start_time, on_time_limit, late_limit, close_time, check_out_start_time, check_out_end_time, effective_days, late_tolerance_minutes, low_attendance_threshold, face_match_threshold, liveness_required, biometric_retention_days, whatsapp_gateway_enabled, whatsapp_webhook_url, privacy_notice_version, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (id) DO UPDATE SET
         school_name=EXCLUDED.school_name, start_time=EXCLUDED.start_time, on_time_limit=EXCLUDED.on_time_limit,
         late_limit=EXCLUDED.late_limit, close_time=EXCLUDED.close_time,
         check_out_start_time=EXCLUDED.check_out_start_time, check_out_end_time=EXCLUDED.check_out_end_time,
         effective_days=EXCLUDED.effective_days, late_tolerance_minutes=EXCLUDED.late_tolerance_minutes,
         low_attendance_threshold=EXCLUDED.low_attendance_threshold, face_match_threshold=EXCLUDED.face_match_threshold,
         liveness_required=EXCLUDED.liveness_required, biometric_retention_days=EXCLUDED.biometric_retention_days,
         whatsapp_gateway_enabled=EXCLUDED.whatsapp_gateway_enabled, whatsapp_webhook_url=EXCLUDED.whatsapp_webhook_url,
         privacy_notice_version=EXCLUDED.privacy_notice_version, updated_at=EXCLUDED.updated_at`,
      [
        st.id, st.schoolName, st.startTime, st.onTimeLimit, st.lateLimit, st.closeTime,
        st.checkOutStartTime, st.checkOutEndTime, JSON.stringify(st.effectiveDays),
        st.lateToleranceMinutes, st.lowAttendanceThreshold, st.faceMatchThreshold,
        st.livenessRequired, st.biometricRetentionDays, st.whatsappGatewayEnabled,
        st.whatsappWebhookUrl, st.privacyNoticeVersion, st.updatedAt,
      ]
    );
  }

  if (shouldSync('attendance_sessions', db.attendance_sessions)) {
    await deleteMissingIds(client, 'attendance_sessions', db.attendance_sessions.map((s) => s.id));
    for (const s of db.attendance_sessions) {
      await client.query(
        `INSERT INTO attendance_sessions (id, name, academic_year_id, start_time, on_time_limit, late_limit, close_time, is_active, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (id) DO UPDATE SET
           name=EXCLUDED.name, academic_year_id=EXCLUDED.academic_year_id, start_time=EXCLUDED.start_time,
           on_time_limit=EXCLUDED.on_time_limit, late_limit=EXCLUDED.late_limit, close_time=EXCLUDED.close_time,
           is_active=EXCLUDED.is_active, updated_at=EXCLUDED.updated_at`,
        [s.id, s.name, s.academicYearId, s.startTime, s.onTimeLimit, s.lateLimit, s.closeTime, s.isActive, s.createdAt, s.updatedAt]
      );
    }
  }

  if (shouldSync('attendances', db.attendances)) {
    await deleteMissingIds(client, 'attendances', db.attendances.map((a) => a.id));
    for (const a of db.attendances) {
      await client.query(
        `INSERT INTO attendances (id, student_id, class_id, academic_year_id, semester, session_id, date, check_in_time, check_out_time, status, method, check_out_method, confidence_score, check_out_confidence_score, liveness_verified, recorded_by_user_id, notes, corrections, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20)
         ON CONFLICT (id) DO UPDATE SET
           student_id=EXCLUDED.student_id, class_id=EXCLUDED.class_id, academic_year_id=EXCLUDED.academic_year_id,
           semester=EXCLUDED.semester, session_id=EXCLUDED.session_id, date=EXCLUDED.date,
           check_in_time=EXCLUDED.check_in_time, check_out_time=EXCLUDED.check_out_time, status=EXCLUDED.status,
           method=EXCLUDED.method, check_out_method=EXCLUDED.check_out_method,
           confidence_score=EXCLUDED.confidence_score, check_out_confidence_score=EXCLUDED.check_out_confidence_score,
           liveness_verified=EXCLUDED.liveness_verified, recorded_by_user_id=EXCLUDED.recorded_by_user_id,
           notes=EXCLUDED.notes, corrections=EXCLUDED.corrections, updated_at=EXCLUDED.updated_at`,
        [
          a.id, a.studentId, a.classId, a.academicYearId, a.semester, a.sessionId, a.date,
          a.checkInTime, a.checkOutTime ?? null, a.status, a.method, a.checkOutMethod ?? null,
          a.confidenceScore, a.checkOutConfidenceScore ?? null, a.livenessVerified,
          a.recordedByUserId, a.notes, JSON.stringify(a.corrections ?? []), a.createdAt, a.updatedAt,
        ]
      );
    }
  }

  if (shouldSync('face_templates', db.face_templates)) {
    await deleteMissingIds(client, 'face_templates', db.face_templates.map((t) => t.id));
    for (const t of db.face_templates) {
      await client.query(
        `INSERT INTO face_templates (id, student_id, encrypted_embedding, sample_count, quality_average, model_version, registered_by_user_id, created_at, updated_at)
         VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET
           student_id=EXCLUDED.student_id, encrypted_embedding=EXCLUDED.encrypted_embedding,
           sample_count=EXCLUDED.sample_count, quality_average=EXCLUDED.quality_average,
           model_version=EXCLUDED.model_version, registered_by_user_id=EXCLUDED.registered_by_user_id, updated_at=EXCLUDED.updated_at`,
        [t.id, t.studentId, JSON.stringify(t.encryptedEmbedding), t.sampleCount, t.qualityAverage, t.modelVersion, t.registeredByUserId, t.createdAt, t.updatedAt]
      );
    }
  }

  if (shouldSync('absence_requests', db.absence_requests)) {
    await deleteMissingIds(client, 'absence_requests', db.absence_requests.map((r) => r.id));
    for (const r of db.absence_requests) {
      await client.query(
        `INSERT INTO absence_requests (id, student_id, class_id, date, type, reason, attachment_note, status, submitted_by_name, verified_by_user_id, verified_by_name, verified_at, verification_note, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (id) DO UPDATE SET
           status=EXCLUDED.status, verified_by_user_id=EXCLUDED.verified_by_user_id,
           verified_by_name=EXCLUDED.verified_by_name, verified_at=EXCLUDED.verified_at,
           verification_note=EXCLUDED.verification_note, updated_at=EXCLUDED.updated_at`,
        [r.id, r.studentId, r.classId, r.date, r.type, r.reason, r.attachmentNote, r.status, r.submittedByName, r.verifiedByUserId, r.verifiedByName, r.verifiedAt, r.verificationNote, r.createdAt, r.updatedAt]
      );
    }
  }

  if (shouldSync('wali_kelas_notes', db.wali_kelas_notes)) {
    await deleteMissingIds(client, 'wali_kelas_notes', db.wali_kelas_notes.map((n) => n.id));
    for (const n of db.wali_kelas_notes) {
      await client.query(
        `INSERT INTO wali_kelas_notes (id, student_id, class_id, author_user_id, author_name, category, note, follow_up_date, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (id) DO UPDATE SET
           category=EXCLUDED.category, note=EXCLUDED.note, follow_up_date=EXCLUDED.follow_up_date, updated_at=EXCLUDED.updated_at`,
        [n.id, n.studentId, n.classId, n.authorUserId, n.authorName, n.category, n.note, n.followUpDate, n.createdAt, n.updatedAt]
      );
    }
  }

  if (shouldSync('notifications', db.notifications)) {
    await deleteMissingIds(client, 'notifications', db.notifications.map((n) => n.id));
    for (const n of db.notifications) {
      await client.query(
        `INSERT INTO notifications (id, type, title, message, target_roles, target_class_id, related_student_id, read_by_user_ids, created_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8::jsonb,$9)
         ON CONFLICT (id) DO UPDATE SET read_by_user_ids=EXCLUDED.read_by_user_ids`,
        [n.id, n.type, n.title, n.message, JSON.stringify(n.targetRoles), n.targetClassId, n.relatedStudentId, JSON.stringify(n.readByUserIds), n.createdAt]
      );
    }
  }

  if (shouldSync('audit_logs', db.audit_logs)) {
    await deleteMissingIds(client, 'audit_logs', db.audit_logs.map((l) => l.id));
    for (const l of db.audit_logs) {
      await client.query(
        `INSERT INTO audit_logs (id, user_id, user_name, user_role, action, entity, entity_id, before_data, after_data, reason, timestamp)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11)
         ON CONFLICT (id) DO NOTHING`,
        [l.id, l.userId, l.userName, l.userRole, l.action, l.entity, l.entityId, l.beforeData ? JSON.stringify(l.beforeData) : null, l.afterData ? JSON.stringify(l.afterData) : null, l.reason, l.timestamp]
      );
    }
  }
}

export async function initPostgresStorage(defaults: DatabaseSchema): Promise<DatabaseSchema | null> {
  const rawUrl = process.env.DATABASE_URL ?? '';
  if (!rawUrl.trim() || rawUrl.trim() === 'MY_DATABASE_URL') {
    storageState.configured = false;
    storageState.connected = false;
    storageState.hostSummary = null;
    storageState.errorSummary = null;
    return null;
  }

  storageState.configured = true;
  const check = parseSafeDatabaseUrl(rawUrl);
  if (!check.valid) {
    storageState.connected = false;
    storageState.errorSummary = check.reason ?? 'DATABASE_URL tidak valid.';
    console.warn(`[Supabase/PostgreSQL] ${storageState.errorSummary}`);
    return null;
  }

  storageState.hostSummary = check.hostSummary ?? null;
  const nextPool = new Pool({
    connectionString: rawUrl.trim(),
    ssl: check.useSsl ? { rejectUnauthorized: false } : false,
    max: 10,
    keepAlive: true,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 20000,
  });

  // Prevent unhandled EventEmitter 'error' crashes when Supabase pooler closes idle sockets
  nextPool.on('error', (err) => {
    console.warn(`[Supabase/PostgreSQL] Pool background warning: ${sanitizeDbError(err)}`);
  });

  try {
    const client = await nextPool.connect();
    try {
      await client.query(SCHEMA_SQL);
      const loaded = await loadSchemaFromPostgres(client, defaults);
      // Only writes collections whose hashes weren't primed (i.e. fresh initial defaults)
      await persistChangedCollections(client, loaded, false);
      pool = nextPool;
      storageState.connected = true;
      storageState.errorSummary = null;
      console.log(`[Supabase/PostgreSQL] Connected (${storageState.hostSummary})`);
      return loaded;
    } finally {
      client.release();
    }
  } catch (err) {
    storageState.connected = false;
    storageState.errorSummary = sanitizeDbError(err);
    console.error(`[Supabase/PostgreSQL] Connection error: ${storageState.errorSummary}`);
    await nextPool.end().catch(() => {});
    return null;
  }
}

export function schedulePostgresSync(snapshot: DatabaseSchema): void {
  if (!pool || !storageState.connected) return;
  const cloned = structuredClone(snapshot);
  syncQueue = syncQueue
    .then(async () => {
      if (!pool) return;
      const client = await pool.connect();
      const onClientError = (err: Error) => {
        console.warn(`[Supabase/PostgreSQL] Client warning: ${sanitizeDbError(err)}`);
      };
      client.on('error', onClientError);
      try {
        await client.query('BEGIN');
        await persistChangedCollections(client, cloned, false);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error(`[Supabase/PostgreSQL] Sync warning: ${sanitizeDbError(err)}`);
      } finally {
        client.removeListener('error', onClientError);
        client.release();
      }
    })
    .catch(() => {});
}

export async function fetchUsersFromPostgres(): Promise<StoredUser[] | null> {
  if (!pool || !storageState.connected) return null;
  try {
    const res = await pool.query('SELECT * FROM users ORDER BY created_at ASC');
    const users: StoredUser[] = res.rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      assignedClassId: r.assigned_class_id,
      teacherId: r.teacher_id,
      isActive: r.is_active,
      passwordHash: r.password_hash,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
    lastSyncedHashes.set('users', hashCollection(users));
    return users;
  } catch (err) {
    console.warn(`[Supabase/PostgreSQL] Refresh users warning: ${sanitizeDbError(err)}`);
    return null;
  }
}
