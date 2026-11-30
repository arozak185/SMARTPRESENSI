import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AcademicCalendarEvent,
  AcademicYear,
  AppNotification,
  AttendanceMode,
  AttendanceRecord,
  AttendanceStatus,
  Department,
  SchoolClass,
  Student,
  Teacher,
  TeachingSchedule,
  UserAccount,
  UserRole,
} from './src/types/index.ts';
import { buildAttendanceRecap, findBestFaceMatch } from './server/attendanceEngine.ts';
import {
  encryptEmbedding,
  generateId,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './server/crypto.ts';
import {
  createStaffUserAccount,
  type DatabaseSchema,
  getDb,
  getStorageStatus,
  initDatabase,
  resetAndLoadStarterSchoolData,
  saveDb,
  syncUsersFromPostgresIfAvailable,
} from './server/db.ts';
import {
  addDaysToDateString,
  getJakartaNowParts,
  timeStringToMinutes,
} from './server/time.ts';

interface AuthenticatedRequest extends Request {
  authUser?: UserAccount;
}

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// Sliding window rate limiter for sensitive auth & biometric endpoints
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip ?? 'unknown'}:${req.path}`;
    const now = Date.now();
    const history = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      res.status(429).json({
        error: 'Terlalu banyak permintaan. Silakan tunggu beberapa saat sebelum mencoba lagi.',
      });
      return;
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}

function sanitizeUser(u: UserAccount & { passwordHash?: string }): UserAccount {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    assignedClassId: u.assignedClassId,
    teacherId: u.teacherId,
    isActive: u.isActive,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function appendAuditLog(
  db: DatabaseSchema,
  actor: { id: string; name: string; role: UserRole | 'SYSTEM' },
  action: string,
  entity: string,
  entityId: string,
  beforeData: unknown,
  afterData: unknown,
  reason = ''
): void {
  db.audit_logs.unshift({
    id: generateId('log'),
    userId: actor.id,
    userName: actor.name,
    userRole: actor.role,
    action,
    entity,
    entityId,
    beforeData,
    afterData,
    reason,
    timestamp: getJakartaNowParts().iso,
  });
  if (db.audit_logs.length > 2000) {
    db.audit_logs.length = 2000;
  }
}

function pushNotification(
  db: DatabaseSchema,
  params: Omit<AppNotification, 'id' | 'readByUserIds' | 'createdAt'>
): void {
  db.notifications.unshift({
    id: generateId('ntf'),
    ...params,
    readByUserIds: [],
    createdAt: getJakartaNowParts().iso,
  });
  if (db.notifications.length > 500) {
    db.notifications.length = 500;
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Token autentikasi tidak valid atau kedaluwarsa.' });
    return;
  }
  const db = getDb();
  const found = db.users.find((u) => u.id === payload.uid && u.isActive);
  if (!found) {
    res.status(401).json({ error: 'Akun pengguna tidak aktif atau tidak ditemukan.' });
    return;
  }
  req.authUser = sanitizeUser(found);
  next();
}

function requireRole(allowed: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!allowed.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Akses ditolak. Peran ${req.authUser.role} tidak memiliki izin untuk aksi ini.`,
      });
      return;
    }
    next();
  };
}

// ---------- PUBLIC & AUTH ENDPOINTS ----------

app.get('/api/health', (_req, res) => {
  const jakarta = getJakartaNowParts();
  const storage = getStorageStatus();
  res.json({
    status: 'ok',
    serverTimeJakarta: jakarta,
    firebaseConfigured: false,
    ...storage,
  });
});

app.get('/api/system/storage-status', requireAuth, requireRole(['SUPER_ADMIN']), (_req, res) => {
  res.json(getStorageStatus());
});

// Public non-PII status for standalone attendance kiosk (/presensi)
app.get('/api/kiosk/status', (_req, res) => {
  const db = getDb();
  const jakarta = getJakartaNowParts();
  const todayAtts = db.attendances.filter((a) => a.date === jakarta.date);
  const datangCount = todayAtts.filter((a) => Boolean(a.checkInTime)).length;
  const pulangCount = todayAtts.filter((a) => Boolean(a.checkOutTime)).length;
  const s = db.attendance_settings;

  res.json({
    schoolName: s.schoolName,
    serverTimeJakarta: jakarta,
    settings: {
      startTime: s.startTime,
      onTimeLimit: s.onTimeLimit,
      lateLimit: s.lateLimit,
      closeTime: s.closeTime,
      checkOutStartTime: s.checkOutStartTime,
      checkOutEndTime: s.checkOutEndTime,
      lateToleranceMinutes: s.lateToleranceMinutes,
      faceMatchThreshold: s.faceMatchThreshold,
      livenessRequired: s.livenessRequired,
    },
    todaySummary: {
      datangCount,
      pulangCount,
    },
  });
});

app.get('/api/auth/bootstrap-status', async (_req, res) => {
  await syncUsersFromPostgresIfAvailable();
  const db = getDb();
  res.json({
    needsSetup: db.users.length === 0,
    schoolName: db.attendance_settings.schoolName,
    serverTimeJakarta: getJakartaNowParts(),
  });
});

app.post('/api/auth/bootstrap', rateLimit(10, 60_000), (req, res) => {
  const db = getDb();
  if (db.users.length > 0) {
    res.status(403).json({
      error: 'Akun administrator awal sudah diklaim. Silakan login menggunakan akun terdaftar.',
    });
    return;
  }

  const { name, email, password, includeStarterData } = req.body as {
    name?: string;
    email?: string;
    password?: string;
    includeStarterData?: boolean;
  };

  if (!name || name.trim().length < 3) {
    res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
    return;
  }
  if (!email || email.trim().length < 3 || /\s/.test(email.trim())) {
    res.status(400).json({ error: 'Format username atau email tidak valid (minimal 3 karakter tanpa spasi).' });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: 'Kata sandi minimal 8 karakter.' });
    return;
  }

  const adminUser = createStaffUserAccount({
    name,
    email,
    password,
    role: 'SUPER_ADMIN',
    assignedClassId: null,
    teacherId: null,
  });

  db.users.push(adminUser);
  appendAuditLog(
    db,
    { id: adminUser.id, name: adminUser.name, role: 'SUPER_ADMIN' },
    'BOOTSTRAP_ADMIN',
    'users',
    adminUser.id,
    null,
    sanitizeUser(adminUser),
    'Klaim akun Super Admin pertama kali'
  );
  saveDb(db);

  if (includeStarterData) {
    resetAndLoadStarterSchoolData({ userId: adminUser.id, userName: adminUser.name });
  }

  const token = signSessionToken(adminUser.id, adminUser.role);
  res.status(201).json({ token, user: sanitizeUser(adminUser) });
});

app.post('/api/auth/login', rateLimit(20, 60_000), async (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ error: 'Username/email dan kata sandi wajib diisi.' });
    return;
  }
  await syncUsersFromPostgresIfAvailable();
  const db = getDb();
  if (db.users.length === 0) {
    res.status(409).json({
      needsSetup: true,
      error:
        'Belum ada akun Super Admin di database. Silakan buat akun Administrator pertama terlebih dahulu.',
    });
    return;
  }
  const normalized = email.trim().toLowerCase();
  const user = db.users.find(
    (u) => u.email.toLowerCase() === normalized || u.name.toLowerCase() === normalized
  );
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Username/email atau kata sandi tidak sesuai.' });
    return;
  }
  if (!user.isActive) {
    res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh Administrator.' });
    return;
  }

  const token = signSessionToken(user.id, user.role);
  appendAuditLog(
    db,
    { id: user.id, name: user.name, role: user.role },
    'LOGIN',
    'auth',
    user.id,
    null,
    { email: user.email },
    'Login sistem'
  );
  saveDb(db);
  res.json({ token, user: sanitizeUser(user) });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({
    user: req.authUser,
    serverTimeJakarta: getJakartaNowParts(),
  });
});

// ---------- REFERENCE & MASTER DATA ENDPOINTS ----------

app.get('/api/master/overview', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;

  // Server-side RBAC scoping for classes & teachers
  const classes =
    user.role === 'WALI_KELAS' && user.assignedClassId
      ? db.classes.filter((c) => c.id === user.assignedClassId)
      : db.classes;

  res.json({
    departments: db.departments,
    classes,
    academicYears: db.academic_years,
    academicCalendars: db.academic_calendars,
    attendanceSettings: db.attendance_settings,
    attendanceSessions: db.attendance_sessions,
    teachers: user.role === 'WALI_KELAS' ? db.teachers.map((t) => ({ ...t, phone: '-' })) : db.teachers,
    teachingSchedules:
      user.role === 'GURU' && user.teacherId
        ? db.teaching_schedules.filter((s) => s.teacherId === user.teacherId)
        : db.teaching_schedules,
    serverTimeJakarta: getJakartaNowParts(),
  });
});

// Departments CRUD (Super Admin)
app.post('/api/departments', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { code, name, description } = req.body as Partial<Department>;
  if (!code?.trim() || !name?.trim()) {
    res.status(400).json({ error: 'Kode dan nama jurusan wajib diisi.' });
    return;
  }
  const now = getJakartaNowParts().iso;
  const item: Department = {
    id: generateId('dept'),
    code: code.trim().toUpperCase(),
    name: name.trim(),
    description: (description ?? '').trim(),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  db.departments.push(item);
  appendAuditLog(db, req.authUser!, 'CREATE', 'departments', item.id, null, item);
  saveDb(db);
  res.status(201).json(item);
});

app.put('/api/departments/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.departments.findIndex((d) => d.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Jurusan tidak ditemukan.' });
    return;
  }
  const before = { ...db.departments[idx] };
  const { code, name, description, isActive } = req.body as Partial<Department>;
  db.departments[idx] = {
    ...before,
    code: code ? code.trim().toUpperCase() : before.code,
    name: name ? name.trim() : before.name,
    description: description !== undefined ? description.trim() : before.description,
    isActive: typeof isActive === 'boolean' ? isActive : before.isActive,
    updatedAt: getJakartaNowParts().iso,
  };
  appendAuditLog(db, req.authUser!, 'UPDATE', 'departments', before.id, before, db.departments[idx]);
  saveDb(db);
  res.json(db.departments[idx]);
});

app.delete('/api/departments/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.departments.findIndex((d) => d.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Jurusan tidak ditemukan.' });
    return;
  }
  const [removed] = db.departments.splice(idx, 1);
  appendAuditLog(db, req.authUser!, 'DELETE', 'departments', removed.id, removed, null);
  saveDb(db);
  res.json({ ok: true });
});

// Classes CRUD (Super Admin)
app.post('/api/classes', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { name, gradeLevel, departmentId, waliKelasTeacherId, academicYearId } =
    req.body as Partial<SchoolClass>;
  if (!name?.trim() || !gradeLevel || !departmentId) {
    res.status(400).json({ error: 'Nama kelas, tingkat, dan jurusan wajib diisi.' });
    return;
  }
  const now = getJakartaNowParts().iso;
  const activeYear = db.academic_years.find((y) => y.isActive)?.id ?? 'ay_2026_2027';
  const item: SchoolClass = {
    id: generateId('cls'),
    name: name.trim(),
    gradeLevel,
    departmentId,
    waliKelasTeacherId: waliKelasTeacherId || null,
    academicYearId: academicYearId || activeYear,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  db.classes.push(item);
  appendAuditLog(db, req.authUser!, 'CREATE', 'classes', item.id, null, item);
  saveDb(db);
  res.status(201).json(item);
});

app.put('/api/classes/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.classes.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Kelas tidak ditemukan.' });
    return;
  }
  const before = { ...db.classes[idx] };
  const body = req.body as Partial<SchoolClass>;
  db.classes[idx] = {
    ...before,
    name: body.name ? body.name.trim() : before.name,
    gradeLevel: body.gradeLevel ?? before.gradeLevel,
    departmentId: body.departmentId ?? before.departmentId,
    waliKelasTeacherId:
      body.waliKelasTeacherId !== undefined ? body.waliKelasTeacherId : before.waliKelasTeacherId,
    academicYearId: body.academicYearId ?? before.academicYearId,
    isActive: typeof body.isActive === 'boolean' ? body.isActive : before.isActive,
    updatedAt: getJakartaNowParts().iso,
  };
  appendAuditLog(db, req.authUser!, 'UPDATE', 'classes', before.id, before, db.classes[idx]);
  saveDb(db);
  res.json(db.classes[idx]);
});

app.delete('/api/classes/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.classes.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Kelas tidak ditemukan.' });
    return;
  }
  const [removed] = db.classes.splice(idx, 1);
  appendAuditLog(db, req.authUser!, 'DELETE', 'classes', removed.id, removed, null);
  saveDb(db);
  res.json({ ok: true });
});

// Academic Years & Calendars
app.post('/api/academic-years', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { name, activeSemester, startDate, endDate, isActive } = req.body as Partial<AcademicYear>;
  if (!name?.trim() || !startDate || !endDate) {
    res.status(400).json({ error: 'Nama tahun pelajaran dan rentang tanggal wajib diisi.' });
    return;
  }
  const now = getJakartaNowParts().iso;
  if (isActive) {
    db.academic_years.forEach((y) => {
      y.isActive = false;
    });
  }
  const item: AcademicYear = {
    id: generateId('ay'),
    name: name.trim(),
    activeSemester: activeSemester ?? 'GANJIL',
    startDate,
    endDate,
    isActive: Boolean(isActive),
    createdAt: now,
    updatedAt: now,
  };
  db.academic_years.push(item);
  appendAuditLog(db, req.authUser!, 'CREATE', 'academic_years', item.id, null, item);
  saveDb(db);
  res.status(201).json(item);
});

app.put('/api/academic-years/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.academic_years.findIndex((y) => y.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Tahun pelajaran tidak ditemukan.' });
    return;
  }
  const before = { ...db.academic_years[idx] };
  const body = req.body as Partial<AcademicYear>;
  if (body.isActive) {
    db.academic_years.forEach((y) => {
      y.isActive = false;
    });
  }
  db.academic_years[idx] = {
    ...before,
    name: body.name ? body.name.trim() : before.name,
    activeSemester: body.activeSemester ?? before.activeSemester,
    startDate: body.startDate ?? before.startDate,
    endDate: body.endDate ?? before.endDate,
    isActive: typeof body.isActive === 'boolean' ? body.isActive : before.isActive,
    updatedAt: getJakartaNowParts().iso,
  };
  appendAuditLog(db, req.authUser!, 'UPDATE', 'academic_years', before.id, before, db.academic_years[idx]);
  saveDb(db);
  res.json(db.academic_years[idx]);
});

app.post('/api/academic-calendars', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { date, title, type, isEffectiveDay, notes, academicYearId } =
    req.body as Partial<AcademicCalendarEvent>;
  if (!date || !title?.trim() || !type) {
    res.status(400).json({ error: 'Tanggal, judul kegiatan, dan tipe kalender wajib diisi.' });
    return;
  }
  const now = getJakartaNowParts().iso;
  const activeYear = db.academic_years.find((y) => y.isActive)?.id ?? 'ay_2026_2027';
  const item: AcademicCalendarEvent = {
    id: generateId('cal'),
    academicYearId: academicYearId || activeYear,
    date,
    title: title.trim(),
    type,
    isEffectiveDay: typeof isEffectiveDay === 'boolean' ? isEffectiveDay : type === 'KEGIATAN_EFEKTIF' || type === 'UJIAN',
    notes: (notes ?? '').trim(),
    createdAt: now,
    updatedAt: now,
  };
  db.academic_calendars.push(item);
  appendAuditLog(db, req.authUser!, 'CREATE', 'academic_calendars', item.id, null, item);
  saveDb(db);
  res.status(201).json(item);
});

app.delete('/api/academic-calendars/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.academic_calendars.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Agenda kalender tidak ditemukan.' });
    return;
  }
  const [removed] = db.academic_calendars.splice(idx, 1);
  appendAuditLog(db, req.authUser!, 'DELETE', 'academic_calendars', removed.id, removed, null);
  saveDb(db);
  res.json({ ok: true });
});

// Teachers & Teaching Schedules
app.post('/api/teachers', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const body = req.body as Partial<Teacher>;
  if (!body.name?.trim() || !body.email?.trim() || !body.role) {
    res.status(400).json({ error: 'Nama, email, dan peran guru wajib diisi.' });
    return;
  }
  const now = getJakartaNowParts().iso;
  const item: Teacher = {
    id: generateId('tch'),
    nipOrNuptk: (body.nipOrNuptk ?? '').trim(),
    name: body.name.trim(),
    email: body.email.trim().toLowerCase(),
    phone: (body.phone ?? '').trim(),
    role: body.role,
    assignedClassId: body.assignedClassId || null,
    subject: (body.subject ?? '').trim(),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  db.teachers.push(item);
  appendAuditLog(db, req.authUser!, 'CREATE', 'teachers', item.id, null, item);
  saveDb(db);
  res.status(201).json(item);
});

app.put('/api/teachers/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.teachers.findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Data guru tidak ditemukan.' });
    return;
  }
  const before = { ...db.teachers[idx] };
  const body = req.body as Partial<Teacher>;
  db.teachers[idx] = {
    ...before,
    nipOrNuptk: body.nipOrNuptk !== undefined ? body.nipOrNuptk.trim() : before.nipOrNuptk,
    name: body.name ? body.name.trim() : before.name,
    email: body.email ? body.email.trim().toLowerCase() : before.email,
    phone: body.phone !== undefined ? body.phone.trim() : before.phone,
    role: body.role ?? before.role,
    assignedClassId: body.assignedClassId !== undefined ? body.assignedClassId : before.assignedClassId,
    subject: body.subject !== undefined ? body.subject.trim() : before.subject,
    isActive: typeof body.isActive === 'boolean' ? body.isActive : before.isActive,
    updatedAt: getJakartaNowParts().iso,
  };
  appendAuditLog(db, req.authUser!, 'UPDATE', 'teachers', before.id, before, db.teachers[idx]);
  saveDb(db);
  res.json(db.teachers[idx]);
});

app.delete('/api/teachers/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.teachers.findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Data guru tidak ditemukan.' });
    return;
  }
  const [removed] = db.teachers.splice(idx, 1);
  appendAuditLog(db, req.authUser!, 'DELETE', 'teachers', removed.id, removed, null);
  saveDb(db);
  res.json({ ok: true });
});

app.post('/api/teaching-schedules', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const body = req.body as Partial<TeachingSchedule>;
  if (!body.teacherId || !body.classId || !body.subject?.trim()) {
    res.status(400).json({ error: 'Guru, kelas, dan mata pelajaran wajib diisi.' });
    return;
  }
  const now = getJakartaNowParts().iso;
  const activeYear = db.academic_years.find((y) => y.isActive)?.id ?? 'ay_2026_2027';
  const item: TeachingSchedule = {
    id: generateId('sch'),
    teacherId: body.teacherId,
    classId: body.classId,
    academicYearId: body.academicYearId ?? activeYear,
    dayOfWeek: Number(body.dayOfWeek) || 1,
    startTime: body.startTime || '07:15',
    endTime: body.endTime || '08:45',
    subject: body.subject.trim(),
    room: (body.room ?? 'Ruang Kelas').trim(),
    createdAt: now,
    updatedAt: now,
  };
  db.teaching_schedules.push(item);
  appendAuditLog(db, req.authUser!, 'CREATE', 'teaching_schedules', item.id, null, item);
  saveDb(db);
  res.status(201).json(item);
});

app.delete('/api/teaching-schedules/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.teaching_schedules.findIndex((s) => s.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    return;
  }
  const [removed] = db.teaching_schedules.splice(idx, 1);
  appendAuditLog(db, req.authUser!, 'DELETE', 'teaching_schedules', removed.id, removed, null);
  saveDb(db);
  res.json({ ok: true });
});

// ---------- STUDENTS CRUD & EXCEL IMPORT ----------

app.get('/api/students', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;
  const classIdFilter = typeof req.query.classId === 'string' ? req.query.classId : '';

  if (user.role === 'WALI_KELAS') {
    if (!user.assignedClassId) {
      res.json([]);
      return;
    }
    if (classIdFilter && classIdFilter !== user.assignedClassId) {
      res.status(403).json({ error: 'Wali kelas hanya diizinkan mengakses siswa kelas binaannya.' });
      return;
    }
    res.json(db.students.filter((s) => s.classId === user.assignedClassId));
    return;
  }

  if (user.role === 'GURU') {
    const allowedClassIds = new Set(
      db.teaching_schedules
        .filter((sch) => !user.teacherId || sch.teacherId === user.teacherId)
        .map((sch) => sch.classId)
    );
    const list = db.students.filter(
      (s) =>
        (allowedClassIds.size === 0 || allowedClassIds.has(s.classId)) &&
        (!classIdFilter || s.classId === classIdFilter)
    );
    // Minimize PII for general subject teachers
    res.json(
      list.map((s) => ({
        ...s,
        address: '-',
        parentPhone: '-',
      }))
    );
    return;
  }

  const results = classIdFilter
    ? db.students.filter((s) => s.classId === classIdFilter)
    : db.students;
  res.json(results);
});

app.post('/api/students', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const body = req.body as Partial<Student>;
  if (!body.nis?.trim() || !body.fullName?.trim() || !body.classId || !body.departmentId) {
    res.status(400).json({ error: 'NIS, nama lengkap, jurusan, dan kelas wajib diisi.' });
    return;
  }
  const duplicateNis = db.students.some((s) => s.nis === body.nis!.trim());
  if (duplicateNis) {
    res.status(409).json({ error: 'NIS sudah terdaftar pada siswa lain.' });
    return;
  }
  const nowParts = getJakartaNowParts();
  const student: Student = {
    id: generateId('stu'),
    nis: body.nis.trim(),
    nisn: (body.nisn ?? '').trim(),
    fullName: body.fullName.trim(),
    gender: body.gender === 'P' ? 'P' : 'L',
    birthPlace: (body.birthPlace ?? '').trim(),
    birthDate: body.birthDate ?? '',
    address: (body.address ?? '').trim(),
    parentName: (body.parentName ?? '').trim(),
    parentPhone: (body.parentPhone ?? '').trim(),
    departmentId: body.departmentId,
    classId: body.classId,
    entryYear: Number(body.entryYear) || new Date().getFullYear(),
    enrolledAt: body.enrolledAt || nowParts.date,
    isActive: typeof body.isActive === 'boolean' ? body.isActive : true,
    photoUrl: body.photoUrl ?? '',
    faceRegistered: false,
    parentConsent: Boolean(body.parentConsent),
    parentConsentDate: body.parentConsent ? nowParts.date : null,
    biometricOptOut: Boolean(body.biometricOptOut),
    createdAt: nowParts.iso,
    updatedAt: nowParts.iso,
  };
  db.students.push(student);
  appendAuditLog(db, req.authUser!, 'CREATE', 'students', student.id, null, student);
  saveDb(db);
  res.status(201).json(student);
});

app.post('/api/students/import', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { rows } = req.body as { rows?: Array<Partial<Student> & { className?: string; departmentCode?: string }> };
  if (!Array.isArray(rows) || rows.length === 0) {
    res.status(400).json({ error: 'Data impor siswa kosong.' });
    return;
  }
  const nowParts = getJakartaNowParts();
  let imported = 0;
  let skipped = 0;

  for (const r of rows.slice(0, 500)) {
    const nis = (r.nis ?? '').toString().trim();
    const fullName = (r.fullName ?? '').toString().trim();
    if (!nis || !fullName || db.students.some((s) => s.nis === nis)) {
      skipped += 1;
      continue;
    }
    const matchedClass =
      db.classes.find((c) => c.id === r.classId) ??
      db.classes.find((c) => c.name.toLowerCase() === (r.className ?? '').toLowerCase());
    const matchedDept =
      db.departments.find((d) => d.id === (r.departmentId ?? matchedClass?.departmentId)) ??
      db.departments.find((d) => d.code.toLowerCase() === (r.departmentCode ?? '').toLowerCase());

    if (!matchedClass || !matchedDept) {
      skipped += 1;
      continue;
    }

    db.students.push({
      id: generateId('stu'),
      nis,
      nisn: (r.nisn ?? '').toString().trim(),
      fullName,
      gender: r.gender === 'P' ? 'P' : 'L',
      birthPlace: (r.birthPlace ?? '').toString().trim(),
      birthDate: (r.birthDate ?? '').toString().trim(),
      address: (r.address ?? '').toString().trim(),
      parentName: (r.parentName ?? '').toString().trim(),
      parentPhone: (r.parentPhone ?? '').toString().trim(),
      departmentId: matchedDept.id,
      classId: matchedClass.id,
      entryYear: Number(r.entryYear) || new Date().getFullYear(),
      enrolledAt: r.enrolledAt || nowParts.date,
      isActive: true,
      photoUrl: '',
      faceRegistered: false,
      parentConsent: Boolean(r.parentConsent),
      parentConsentDate: r.parentConsent ? nowParts.date : null,
      biometricOptOut: Boolean(r.biometricOptOut),
      createdAt: nowParts.iso,
      updatedAt: nowParts.iso,
    });
    imported += 1;
  }

  appendAuditLog(
    db,
    req.authUser!,
    'IMPORT_STUDENTS',
    'students',
    'batch',
    null,
    { imported, skipped },
    'Impor data siswa Excel'
  );
  saveDb(db);
  res.json({ imported, skipped });
});

app.put('/api/students/:id', requireAuth, requireRole(['SUPER_ADMIN', 'WALI_KELAS']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;
  const idx = db.students.findIndex((s) => s.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }
  const before = { ...db.students[idx] };
  if (user.role === 'WALI_KELAS' && before.classId !== user.assignedClassId) {
    res.status(403).json({ error: 'Wali kelas tidak diizinkan mengubah data siswa kelas lain.' });
    return;
  }

  const body = req.body as Partial<Student>;
  const nowParts = getJakartaNowParts();

  // Wali kelas can only update consent/contact notes, not transfer classes or deactivate
  if (user.role === 'WALI_KELAS') {
    db.students[idx] = {
      ...before,
      parentName: body.parentName !== undefined ? body.parentName.trim() : before.parentName,
      parentPhone: body.parentPhone !== undefined ? body.parentPhone.trim() : before.parentPhone,
      address: body.address !== undefined ? body.address.trim() : before.address,
      updatedAt: nowParts.iso,
    };
  } else {
    db.students[idx] = {
      ...before,
      nis: body.nis ? body.nis.trim() : before.nis,
      nisn: body.nisn !== undefined ? body.nisn.trim() : before.nisn,
      fullName: body.fullName ? body.fullName.trim() : before.fullName,
      gender: body.gender ?? before.gender,
      birthPlace: body.birthPlace !== undefined ? body.birthPlace.trim() : before.birthPlace,
      birthDate: body.birthDate !== undefined ? body.birthDate : before.birthDate,
      address: body.address !== undefined ? body.address.trim() : before.address,
      parentName: body.parentName !== undefined ? body.parentName.trim() : before.parentName,
      parentPhone: body.parentPhone !== undefined ? body.parentPhone.trim() : before.parentPhone,
      departmentId: body.departmentId ?? before.departmentId,
      classId: body.classId ?? before.classId,
      entryYear: body.entryYear ?? before.entryYear,
      enrolledAt: body.enrolledAt ?? before.enrolledAt,
      isActive: typeof body.isActive === 'boolean' ? body.isActive : before.isActive,
      photoUrl: body.photoUrl !== undefined ? body.photoUrl : before.photoUrl,
      parentConsent:
        typeof body.parentConsent === 'boolean' ? body.parentConsent : before.parentConsent,
      parentConsentDate:
        body.parentConsent === true && !before.parentConsent
          ? nowParts.date
          : body.parentConsent === false
            ? null
            : before.parentConsentDate,
      biometricOptOut:
        typeof body.biometricOptOut === 'boolean' ? body.biometricOptOut : before.biometricOptOut,
      updatedAt: nowParts.iso,
    };
  }

  appendAuditLog(db, user, 'UPDATE', 'students', before.id, before, db.students[idx]);
  saveDb(db);
  res.json(db.students[idx]);
});

app.delete('/api/students/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.students.findIndex((s) => s.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }
  const [removed] = db.students.splice(idx, 1);
  // Also purge biometric templates upon deletion (UU PDP right to erasure)
  db.face_templates = db.face_templates.filter((t) => t.studentId !== removed.id);
  appendAuditLog(db, req.authUser!, 'DELETE', 'students', removed.id, removed, null, 'Penghapusan data siswa & templat biometrik');
  saveDb(db);
  res.json({ ok: true });
});

// ---------- BIOMETRIC FACE REGISTRATION & MATCHING ----------

app.get('/api/face-templates', requireAuth, requireRole(['SUPER_ADMIN', 'PETUGAS_PIKET']), (_req, res) => {
  const db = getDb();
  // Never return encrypted or raw embedding vectors in list responses
  res.json(
    db.face_templates.map((t) => ({
      id: t.id,
      studentId: t.studentId,
      sampleCount: t.sampleCount,
      qualityAverage: t.qualityAverage,
      modelVersion: t.modelVersion,
      registeredByUserId: t.registeredByUserId,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }))
  );
});

app.post('/api/face-templates', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { studentId, embedding, sampleCount, qualityAverage, previewPhotoDataUrl } = req.body as {
    studentId?: string;
    embedding?: number[];
    sampleCount?: number;
    qualityAverage?: number;
    previewPhotoDataUrl?: string;
  };

  if (!studentId || !Array.isArray(embedding) || embedding.length !== 128) {
    res.status(400).json({ error: 'Embedding wajah 128-dimensi yang valid diperlukan.' });
    return;
  }
  const studentIdx = db.students.findIndex((s) => s.id === studentId);
  if (studentIdx === -1) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }
  const student = db.students[studentIdx];
  if (!student.parentConsent) {
    res.status(403).json({
      error:
        'Persetujuan orang tua/wali (UU No. 27 Tahun 2022) wajib dicatat sebelum mendaftarkan data biometrik siswa.',
    });
    return;
  }
  if (student.biometricOptOut) {
    res.status(403).json({
      error: 'Siswa memilih jalur alternatif non-biometrik (opt-out aktif).',
    });
    return;
  }

  const now = getJakartaNowParts().iso;
  const encryptedEmbedding = encryptEmbedding(embedding);
  const existingIdx = db.face_templates.findIndex((t) => t.studentId === studentId);

  let templateId: string;
  if (existingIdx !== -1) {
    templateId = db.face_templates[existingIdx].id;
    db.face_templates[existingIdx] = {
      ...db.face_templates[existingIdx],
      encryptedEmbedding,
      sampleCount: Number(sampleCount) || 3,
      qualityAverage: Number(qualityAverage) || 0.88,
      modelVersion: 'face-api-resnet34-128d',
      registeredByUserId: req.authUser!.id,
      updatedAt: now,
    };
  } else {
    templateId = generateId('ftpl');
    db.face_templates.push({
      id: templateId,
      studentId,
      encryptedEmbedding,
      sampleCount: Number(sampleCount) || 3,
      qualityAverage: Number(qualityAverage) || 0.88,
      modelVersion: 'face-api-resnet34-128d',
      registeredByUserId: req.authUser!.id,
      createdAt: now,
      updatedAt: now,
    });
  }

  db.students[studentIdx] = {
    ...student,
    faceRegistered: true,
    photoUrl: previewPhotoDataUrl && previewPhotoDataUrl.startsWith('data:image/') ? previewPhotoDataUrl : student.photoUrl,
    updatedAt: now,
  };

  appendAuditLog(
    db,
    req.authUser!,
    existingIdx !== -1 ? 'UPDATE_BIOMETRIC' : 'REGISTER_BIOMETRIC',
    'face_templates',
    templateId,
    null,
    { studentId, sampleCount, qualityAverage },
    'Penyimpanan templat biometrik terenkripsi AES-256-GCM'
  );
  saveDb(db);
  res.status(201).json({
    id: templateId,
    studentId,
    sampleCount: Number(sampleCount) || 3,
    qualityAverage: Number(qualityAverage) || 0.88,
    updatedAt: now,
  });
});

app.delete('/api/face-templates/:studentId', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { studentId } = req.params;
  const beforeCount = db.face_templates.length;
  db.face_templates = db.face_templates.filter((t) => t.studentId !== studentId);
  if (db.face_templates.length === beforeCount) {
    res.status(404).json({ error: 'Templat biometrik siswa tidak ditemukan.' });
    return;
  }
  const stuIdx = db.students.findIndex((s) => s.id === studentId);
  if (stuIdx !== -1) {
    db.students[stuIdx].faceRegistered = false;
    db.students[stuIdx].updatedAt = getJakartaNowParts().iso;
  }
  appendAuditLog(db, req.authUser!, 'DELETE_BIOMETRIC', 'face_templates', studentId, { studentId }, null, 'Penghapusan templat wajah');
  saveDb(db);
  res.json({ ok: true });
});

// Accuracy test endpoint (Super Admin) — matches probe without recording attendance
app.post('/api/face-templates/test-match', requireAuth, requireRole(['SUPER_ADMIN']), (req, res) => {
  const { embedding, threshold } = req.body as { embedding?: number[]; threshold?: number };
  if (!Array.isArray(embedding) || embedding.length !== 128) {
    res.status(400).json({ error: 'Embedding wajah 128-dimensi tidak valid.' });
    return;
  }
  const db = getDb();
  const match = findBestFaceMatch(db, embedding, threshold);
  const cls = match.student ? db.classes.find((c) => c.id === match.student!.classId) : null;
  res.json({
    matched: match.matched,
    distance: match.distance,
    confidenceScore: match.confidenceScore,
    thresholdUsed: match.thresholdUsed,
    student: match.student
      ? {
          id: match.student.id,
          nis: match.student.nis,
          fullName: match.student.fullName,
          className: cls?.name ?? '-',
        }
      : null,
  });
});

function processFaceRecognition(
  db: DatabaseSchema,
  body: {
    embedding?: number[];
    mode?: AttendanceMode;
    livenessVerified?: boolean;
    livenessChallenge?: string;
  },
  actor: { id: string; name: string; role: UserRole | 'SYSTEM' }
): { statusCode: number; payload: Record<string, unknown> } {
  const mode: AttendanceMode = body.mode === 'PULANG' ? 'PULANG' : 'DATANG';
  const { embedding, livenessVerified, livenessChallenge } = body;

  if (
    !Array.isArray(embedding) ||
    embedding.length !== 128 ||
    !embedding.every((n) => typeof n === 'number' && Number.isFinite(n))
  ) {
    return { statusCode: 400, payload: { error: 'Vektor embedding wajah tidak valid.' } };
  }

  const settings = db.attendance_settings;
  if (settings.livenessRequired && !livenessVerified) {
    return {
      statusCode: 400,
      payload: {
        error: 'Verifikasi keaslian wajah (Liveness Detection) wajib diselesaikan sebelum pencatatan.',
      },
    };
  }

  const nowParts = getJakartaNowParts();
  const match = findBestFaceMatch(db, embedding);
  if (!match.matched || !match.student) {
    return {
      statusCode: 404,
      payload: {
        matched: false,
        distance: match.distance,
        thresholdUsed: match.thresholdUsed,
        error: 'Wajah tidak dikenali atau belum terdaftar pada database biometrik sekolah.',
      },
    };
  }

  const student = match.student;
  const cls = db.classes.find((c) => c.id === student.classId);
  const activeYear = db.academic_years.find((y) => y.isActive) ?? db.academic_years[0];
  const activeSession = db.attendance_sessions.find((s) => s.isActive) ?? db.attendance_sessions[0];
  const sessionId = activeSession?.id ?? 'sess_pagi';
  const nowMinutes = timeStringToMinutes(nowParts.time.slice(0, 5));

  const minimalStudent = {
    id: student.id,
    nis: student.nis,
    fullName: student.fullName,
    className: cls?.name ?? '-',
    photoUrl: student.photoUrl,
  };

  const existingIdx = db.attendances.findIndex(
    (a) => a.studentId === student.id && a.date === nowParts.date && a.sessionId === sessionId
  );

  if (mode === 'PULANG') {
    const checkOutStartMin = timeStringToMinutes(settings.checkOutStartTime || '12:00');
    const checkOutEndMin = timeStringToMinutes(settings.checkOutEndTime || '18:00');

    if (nowMinutes < checkOutStartMin) {
      return {
        statusCode: 400,
        payload: {
          error: `Sesi presensi pulang belum dibuka. Jam mulai pulang adalah pukul ${settings.checkOutStartTime || '12:00'} WIB.`,
        },
      };
    }
    if (nowMinutes > checkOutEndMin) {
      return {
        statusCode: 400,
        payload: {
          error: `Batas waktu presensi pulang (${settings.checkOutEndTime || '18:00'} WIB) telah berakhir. Hubungi petugas piket.`,
        },
      };
    }

    if (existingIdx === -1) {
      return {
        statusCode: 400,
        payload: {
          matched: true,
          student: minimalStudent,
          error: `${student.fullName} belum tercatat presensi datang hari ini. Silakan lakukan presensi datang atau hubungi petugas piket.`,
        },
      };
    }

    const existing = db.attendances[existingIdx];
    if (existing.status !== 'HADIR' && existing.status !== 'TERLAMBAT') {
      return {
        statusCode: 400,
        payload: {
          matched: true,
          student: minimalStudent,
          error: `${student.fullName} berstatus ${existing.status} hari ini sehingga tidak dapat melakukan presensi pulang.`,
        },
      };
    }

    if (existing.checkOutTime) {
      return {
        statusCode: 409,
        payload: {
          duplicate: true,
          matched: true,
          mode,
          message: `${student.fullName} sudah melakukan presensi pulang hari ini pada pukul ${existing.checkOutTime} WIB.`,
          student: minimalStudent,
          record: existing,
        },
      };
    }

    const before = { ...existing };
    const updated: AttendanceRecord = {
      ...existing,
      checkOutTime: nowParts.time,
      checkOutMethod: 'FACE_RECOGNITION',
      checkOutConfidenceScore: match.confidenceScore,
      notes: livenessChallenge
        ? existing.notes
          ? `${existing.notes} | Pulang (${livenessChallenge})`
          : `Pulang (${livenessChallenge})`
        : existing.notes,
      updatedAt: nowParts.iso,
    };

    db.attendances[existingIdx] = updated;
    pushNotification(db, {
      type: 'FACE_CHECKIN',
      title: `Presensi Pulang: ${student.fullName}`,
      message: `${student.fullName} (${cls?.name ?? '-'}) tercatat pulang pukul ${nowParts.time} WIB via Face Recognition.`,
      targetRoles: ['SUPER_ADMIN', 'PETUGAS_PIKET', 'WALI_KELAS'],
      targetClassId: student.classId,
      relatedStudentId: student.id,
    });
    appendAuditLog(
      db,
      actor,
      'FACE_CHECKOUT',
      'attendances',
      updated.id,
      { checkOutTime: before.checkOutTime },
      { studentId: student.id, checkOutTime: nowParts.time, confidenceScore: match.confidenceScore }
    );
    saveDb(db);

    return {
      statusCode: 200,
      payload: {
        matched: true,
        duplicate: false,
        mode,
        distance: match.distance,
        confidenceScore: match.confidenceScore,
        student: minimalStudent,
        record: updated,
      },
    };
  }

  // mode === 'DATANG'
  if (existingIdx !== -1) {
    const duplicate = db.attendances[existingIdx];
    const reasonText =
      duplicate.checkInTime || duplicate.status === 'HADIR' || duplicate.status === 'TERLAMBAT'
        ? `${student.fullName} sudah melakukan presensi datang hari ini pada pukul ${duplicate.checkInTime ?? '-'} WIB (${duplicate.status}).`
        : `${student.fullName} sudah tercatat berstatus ${duplicate.status} hari ini.`;
    return {
      statusCode: 409,
      payload: {
        duplicate: true,
        matched: true,
        mode,
        message: reasonText,
        student: minimalStudent,
        record: duplicate,
      },
    };
  }

  const startMin = timeStringToMinutes(settings.startTime);
  const onTimeLimitMin = timeStringToMinutes(settings.onTimeLimit) + settings.lateToleranceMinutes;
  const closeMin = timeStringToMinutes(settings.closeTime);

  if (nowMinutes < startMin) {
    return {
      statusCode: 400,
      payload: {
        error: `Sesi presensi datang belum dibuka. Jam mulai presensi adalah pukul ${settings.startTime} WIB.`,
      },
    };
  }

  let status: AttendanceStatus = 'HADIR';
  if (nowMinutes > closeMin || nowMinutes > onTimeLimitMin) {
    status = 'TERLAMBAT';
  }

  const record: AttendanceRecord = {
    id: generateId('att'),
    studentId: student.id,
    classId: student.classId,
    academicYearId: activeYear?.id ?? 'ay_2026_2027',
    semester: activeYear?.activeSemester ?? 'GANJIL',
    sessionId,
    date: nowParts.date,
    checkInTime: nowParts.time,
    checkOutTime: null,
    status,
    method: 'FACE_RECOGNITION',
    checkOutMethod: null,
    confidenceScore: match.confidenceScore,
    checkOutConfidenceScore: null,
    livenessVerified: Boolean(livenessVerified),
    recordedByUserId: actor.id === 'kiosk_public' ? null : actor.id,
    notes: livenessChallenge ? `Liveness: ${livenessChallenge}` : '',
    corrections: [],
    createdAt: nowParts.iso,
    updatedAt: nowParts.iso,
  };

  db.attendances.unshift(record);
  pushNotification(db, {
    type: status === 'TERLAMBAT' ? 'LATE_ALERT' : 'FACE_CHECKIN',
    title:
      status === 'TERLAMBAT'
        ? `Siswa Terlambat: ${student.fullName}`
        : `Presensi Datang: ${student.fullName}`,
    message: `${student.fullName} (${cls?.name ?? '-'}) tercatat ${status} pukul ${nowParts.time} WIB via Face Recognition.`,
    targetRoles: ['SUPER_ADMIN', 'PETUGAS_PIKET', 'WALI_KELAS'],
    targetClassId: student.classId,
    relatedStudentId: student.id,
  });
  appendAuditLog(
    db,
    actor,
    'FACE_CHECKIN',
    'attendances',
    record.id,
    null,
    { studentId: student.id, status, confidenceScore: match.confidenceScore, time: nowParts.time }
  );
  saveDb(db);

  return {
    statusCode: 201,
    payload: {
      matched: true,
      duplicate: false,
      mode,
      distance: match.distance,
      confidenceScore: match.confidenceScore,
      student: minimalStudent,
      record,
    },
  };
}

// Public standalone kiosk face recognition endpoint (strictly minimized response, no PII list)
app.post('/api/kiosk/face-recognize', rateLimit(60, 60_000), (req, res) => {
  const db = getDb();
  const result = processFaceRecognition(
    db,
    req.body as {
      embedding?: number[];
      mode?: AttendanceMode;
      livenessVerified?: boolean;
      livenessChallenge?: string;
    },
    { id: 'kiosk_public', name: 'Kios Presensi Mandiri', role: 'SYSTEM' }
  );

  const payload = { ...result.payload };
  if (payload.record && typeof payload.record === 'object') {
    const rec = payload.record as AttendanceRecord;
    payload.record = {
      id: rec.id,
      date: rec.date,
      checkInTime: rec.checkInTime,
      checkOutTime: rec.checkOutTime,
      status: rec.status,
      method: rec.method,
      checkOutMethod: rec.checkOutMethod ?? null,
    };
  }
  res.status(result.statusCode).json(payload);
});

// Face recognition check-in / check-out endpoint (Super Admin & Petugas Piket)
app.post(
  '/api/attendance/face-recognize',
  requireAuth,
  requireRole(['SUPER_ADMIN', 'PETUGAS_PIKET']),
  rateLimit(60, 60_000),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const actor = req.authUser!;
    const result = processFaceRecognition(
      db,
      req.body as {
        embedding?: number[];
        mode?: AttendanceMode;
        livenessVerified?: boolean;
        livenessChallenge?: string;
      },
      { id: actor.id, name: actor.name, role: actor.role }
    );
    res.status(result.statusCode).json(result.payload);
  }
);

// ---------- ATTENDANCE OPERATIONS, MANUAL & CORRECTION ----------

app.get('/api/attendances', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;
  const date = typeof req.query.date === 'string' ? req.query.date : getJakartaNowParts().date;
  const classId = typeof req.query.classId === 'string' ? req.query.classId : '';

  if (user.role === 'WALI_KELAS') {
    if (!user.assignedClassId) {
      res.json([]);
      return;
    }
    if (classId && classId !== user.assignedClassId) {
      res.status(403).json({ error: 'Wali kelas hanya dapat mengakses presensi kelas binaannya.' });
      return;
    }
    res.json(
      db.attendances.filter((a) => a.date === date && a.classId === user.assignedClassId)
    );
    return;
  }

  res.json(
    db.attendances.filter(
      (a) => a.date === date && (!classId || a.classId === classId)
    )
  );
});

app.post(
  '/api/attendances/manual',
  requireAuth,
  requireRole(['SUPER_ADMIN', 'PETUGAS_PIKET', 'WALI_KELAS']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const { studentId, date, status, reason, checkInTime, checkOutTime } = req.body as {
      studentId?: string;
      date?: string;
      status?: AttendanceStatus;
      reason?: string;
      checkInTime?: string;
      checkOutTime?: string;
    };

    if (!studentId || !status) {
      res.status(400).json({ error: 'Siswa dan status kehadiran wajib diisi.' });
      return;
    }
    if (!reason || reason.trim().length < 5) {
      res.status(400).json({ error: 'Alasan presensi manual/koreksi wajib diisi (minimal 5 karakter).' });
      return;
    }

    const student = db.students.find((s) => s.id === studentId);
    if (!student) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }

    if (user.role === 'WALI_KELAS' && student.classId !== user.assignedClassId) {
      res.status(403).json({ error: 'Wali kelas hanya dapat memperbarui presensi siswa kelas binaannya.' });
      return;
    }

    const nowParts = getJakartaNowParts();
    const targetDate = date || nowParts.date;
    const activeYear = db.academic_years.find((y) => y.isActive) ?? db.academic_years[0];
    const activeSession = db.attendance_sessions.find((s) => s.isActive) ?? db.attendance_sessions[0];
    const sessionId = activeSession?.id ?? 'sess_pagi';
    const isPresent = status === 'HADIR' || status === 'TERLAMBAT';

    const existingIdx = db.attendances.findIndex(
      (a) => a.studentId === studentId && a.date === targetDate && a.sessionId === sessionId
    );

    if (existingIdx !== -1) {
      const before = { ...db.attendances[existingIdx] };
      const correction = {
        updatedByUserId: user.id,
        updatedByName: user.name,
        updatedAt: nowParts.iso,
        beforeStatus: before.status,
        afterStatus: status,
        reason: reason.trim(),
      };
      const resolvedCheckOut = isPresent
        ? checkOutTime !== undefined
          ? checkOutTime.trim() || null
          : before.checkOutTime ?? null
        : null;
      db.attendances[existingIdx] = {
        ...before,
        status,
        checkInTime: isPresent ? checkInTime || before.checkInTime || nowParts.time : null,
        checkOutTime: resolvedCheckOut,
        checkOutMethod: resolvedCheckOut
          ? before.checkOutMethod || 'MANUAL_PIKET'
          : null,
        notes: reason.trim(),
        corrections: [...before.corrections, correction],
        updatedAt: nowParts.iso,
      };
      pushNotification(db, {
        type: 'ATTENDANCE_UPDATED',
        title: `Koreksi Presensi: ${student.fullName}`,
        message: `Status diubah dari ${before.status} menjadi ${status} oleh ${user.name}. Alasan: ${reason.trim()}`,
        targetRoles: ['SUPER_ADMIN', 'PETUGAS_PIKET', 'WALI_KELAS'],
        targetClassId: student.classId,
        relatedStudentId: student.id,
      });
      appendAuditLog(
        db,
        user,
        'CORRECT_ATTENDANCE',
        'attendances',
        before.id,
        before,
        db.attendances[existingIdx],
        reason.trim()
      );
      saveDb(db);
      res.json(db.attendances[existingIdx]);
      return;
    }

    const normalizedCheckOut =
      isPresent && checkOutTime && checkOutTime.trim() ? checkOutTime.trim() : null;
    const created: AttendanceRecord = {
      id: generateId('att'),
      studentId: student.id,
      classId: student.classId,
      academicYearId: activeYear?.id ?? 'ay_2026_2027',
      semester: activeYear?.activeSemester ?? 'GANJIL',
      sessionId,
      date: targetDate,
      checkInTime: isPresent ? checkInTime || nowParts.time : null,
      checkOutTime: normalizedCheckOut,
      status,
      method: 'MANUAL_PIKET',
      checkOutMethod: normalizedCheckOut ? 'MANUAL_PIKET' : null,
      confidenceScore: null,
      checkOutConfidenceScore: null,
      livenessVerified: false,
      recordedByUserId: user.id,
      notes: reason.trim(),
      corrections: [],
      createdAt: nowParts.iso,
      updatedAt: nowParts.iso,
    };
    db.attendances.unshift(created);
    pushNotification(db, {
      type: 'ATTENDANCE_UPDATED',
      title: `Presensi Manual: ${student.fullName}`,
      message: `${student.fullName} dicatat sebagai ${status} oleh ${user.name}. Keterangan: ${reason.trim()}`,
      targetRoles: ['SUPER_ADMIN', 'PETUGAS_PIKET', 'WALI_KELAS'],
      targetClassId: student.classId,
      relatedStudentId: student.id,
    });
    appendAuditLog(db, user, 'MANUAL_ATTENDANCE', 'attendances', created.id, null, created, reason.trim());
    saveDb(db);
    res.status(201).json(created);
  }
);

// ---------- ABSENCE REQUESTS & VERIFICATION ----------

app.get('/api/absence-requests', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;
  if (user.role === 'WALI_KELAS') {
    res.json(db.absence_requests.filter((r) => r.classId === user.assignedClassId));
    return;
  }
  res.json(db.absence_requests);
});

app.post(
  '/api/absence-requests',
  requireAuth,
  requireRole(['SUPER_ADMIN', 'PETUGAS_PIKET', 'WALI_KELAS']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const { studentId, date, type, reason, attachmentNote } = req.body as {
      studentId?: string;
      date?: string;
      type?: 'SAKIT' | 'IZIN' | 'DISPENSASI';
      reason?: string;
      attachmentNote?: string;
    };
    if (!studentId || !date || !type || !reason?.trim()) {
      res.status(400).json({ error: 'Siswa, tanggal, jenis keterangan, dan alasan wajib diisi.' });
      return;
    }
    const student = db.students.find((s) => s.id === studentId);
    if (!student) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }
    if (user.role === 'WALI_KELAS' && student.classId !== user.assignedClassId) {
      res.status(403).json({ error: 'Wali kelas hanya dapat mengajukan keterangan untuk kelas binaannya.' });
      return;
    }
    const now = getJakartaNowParts().iso;
    const item = {
      id: generateId('abs'),
      studentId,
      classId: student.classId,
      date,
      type,
      reason: reason.trim(),
      attachmentNote: (attachmentNote ?? '').trim(),
      status: 'PENDING' as const,
      submittedByName: user.name,
      verifiedByUserId: null,
      verifiedByName: null,
      verifiedAt: null,
      verificationNote: '',
      createdAt: now,
      updatedAt: now,
    };
    db.absence_requests.unshift(item);
    appendAuditLog(db, user, 'CREATE', 'absence_requests', item.id, null, item);
    saveDb(db);
    res.status(201).json(item);
  }
);

app.post(
  '/api/absence-requests/:id/verify',
  requireAuth,
  requireRole(['SUPER_ADMIN', 'PETUGAS_PIKET', 'WALI_KELAS']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const idx = db.absence_requests.findIndex((r) => r.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Pengajuan izin/sakit tidak ditemukan.' });
      return;
    }
    const reqItem = db.absence_requests[idx];
    if (user.role === 'WALI_KELAS' && reqItem.classId !== user.assignedClassId) {
      res.status(403).json({ error: 'Wali kelas hanya dapat memverifikasi keterangan kelas binaannya.' });
      return;
    }
    const { decision, verificationNote } = req.body as {
      decision?: 'APPROVED' | 'REJECTED';
      verificationNote?: string;
    };
    if (decision !== 'APPROVED' && decision !== 'REJECTED') {
      res.status(400).json({ error: 'Keputusan verifikasi harus APPROVED atau REJECTED.' });
      return;
    }

    const nowParts = getJakartaNowParts();
    const before = { ...reqItem };
    db.absence_requests[idx] = {
      ...reqItem,
      status: decision,
      verifiedByUserId: user.id,
      verifiedByName: user.name,
      verifiedAt: nowParts.iso,
      verificationNote: (verificationNote ?? '').trim(),
      updatedAt: nowParts.iso,
    };

    // If approved, synchronize attendance record
    if (decision === 'APPROVED') {
      const activeYear = db.academic_years.find((y) => y.isActive) ?? db.academic_years[0];
      const activeSession = db.attendance_sessions.find((s) => s.isActive) ?? db.attendance_sessions[0];
      const sessionId = activeSession?.id ?? 'sess_pagi';
      const attIdx = db.attendances.findIndex(
        (a) => a.studentId === reqItem.studentId && a.date === reqItem.date && a.sessionId === sessionId
      );
      if (attIdx !== -1) {
        const oldAtt = { ...db.attendances[attIdx] };
        db.attendances[attIdx] = {
          ...oldAtt,
          status: reqItem.type,
          method: 'ABSENCE_VERIFIED',
          notes: `Terverifikasi: ${reqItem.reason}`,
          corrections: [
            ...oldAtt.corrections,
            {
              updatedByUserId: user.id,
              updatedByName: user.name,
              updatedAt: nowParts.iso,
              beforeStatus: oldAtt.status,
              afterStatus: reqItem.type,
              reason: `Verifikasi surat ${reqItem.type}`,
            },
          ],
          updatedAt: nowParts.iso,
        };
      } else {
        db.attendances.unshift({
          id: generateId('att'),
          studentId: reqItem.studentId,
          classId: reqItem.classId,
          academicYearId: activeYear?.id ?? 'ay_2026_2027',
          semester: activeYear?.activeSemester ?? 'GANJIL',
          sessionId,
          date: reqItem.date,
          checkInTime: null,
          checkOutTime: null,
          status: reqItem.type,
          method: 'ABSENCE_VERIFIED',
          checkOutMethod: null,
          confidenceScore: null,
          checkOutConfidenceScore: null,
          livenessVerified: false,
          recordedByUserId: user.id,
          notes: `Terverifikasi: ${reqItem.reason}`,
          corrections: [],
          createdAt: nowParts.iso,
          updatedAt: nowParts.iso,
        });
      }
    }

    appendAuditLog(
      db,
      user,
      `VERIFY_ABSENCE_${decision}`,
      'absence_requests',
      reqItem.id,
      before,
      db.absence_requests[idx],
      verificationNote ?? ''
    );
    saveDb(db);
    res.json(db.absence_requests[idx]);
  }
);

// ---------- WALI KELAS NOTES ----------

app.get('/api/wali-notes', requireAuth, requireRole(['SUPER_ADMIN', 'WALI_KELAS']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;
  if (user.role === 'WALI_KELAS') {
    res.json(db.wali_kelas_notes.filter((n) => n.classId === user.assignedClassId));
    return;
  }
  res.json(db.wali_kelas_notes);
});

app.post('/api/wali-notes', requireAuth, requireRole(['SUPER_ADMIN', 'WALI_KELAS']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;
  const { studentId, category, note, followUpDate } = req.body as {
    studentId?: string;
    category?: 'PEMBINAAN' | 'PERINGATAN' | 'KONSELING' | 'APRESIASI';
    note?: string;
    followUpDate?: string;
  };
  if (!studentId || !note?.trim()) {
    res.status(400).json({ error: 'Siswa dan isi catatan pembinaan wajib diisi.' });
    return;
  }
  const student = db.students.find((s) => s.id === studentId);
  if (!student) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }
  if (user.role === 'WALI_KELAS' && student.classId !== user.assignedClassId) {
    res.status(403).json({ error: 'Wali kelas hanya dapat mencatat pembinaan untuk siswa kelas binaannya.' });
    return;
  }
  const now = getJakartaNowParts().iso;
  const item = {
    id: generateId('note'),
    studentId,
    classId: student.classId,
    authorUserId: user.id,
    authorName: user.name,
    category: category ?? 'PEMBINAAN',
    note: note.trim(),
    followUpDate: followUpDate || null,
    createdAt: now,
    updatedAt: now,
  };
  db.wali_kelas_notes.unshift(item);
  appendAuditLog(db, user, 'CREATE', 'wali_kelas_notes', item.id, null, item);
  saveDb(db);
  res.status(201).json(item);
});

// ---------- ANALYTICS, DASHBOARD & RECAP ----------

app.get('/api/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;
  const nowParts = getJakartaNowParts();
  const today = nowParts.date;
  const fourteenDaysAgo = addDaysToDateString(today, -14);

  const scopedClassId = user.role === 'WALI_KELAS' ? (user.assignedClassId ?? '__none__') : undefined;
  const scopedStudents = db.students.filter(
    (s) => s.isActive && (!scopedClassId || s.classId === scopedClassId)
  );
  const todayAttendances = db.attendances.filter(
    (a) => a.date === today && (!scopedClassId || a.classId === scopedClassId)
  );
  const attMap = new Map(todayAttendances.map((a) => [a.studentId, a]));

  let hadir = 0;
  let terlambat = 0;
  let sakit = 0;
  let izin = 0;
  let alpa = 0;
  let dispensasi = 0;
  let belumPresensi = 0;

  const missingStudents: Array<{ id: string; nis: string; fullName: string; className: string }> = [];
  const lateStudents: Array<{
    id: string;
    nis: string;
    fullName: string;
    className: string;
    checkInTime: string | null;
  }> = [];

  const classMap = new Map(db.classes.map((c) => [c.id, c]));

  for (const stu of scopedStudents) {
    const rec = attMap.get(stu.id);
    const className = classMap.get(stu.classId)?.name ?? '-';
    if (!rec) {
      belumPresensi += 1;
      missingStudents.push({ id: stu.id, nis: stu.nis, fullName: stu.fullName, className });
      continue;
    }
    if (rec.status === 'HADIR') hadir += 1;
    else if (rec.status === 'TERLAMBAT') {
      terlambat += 1;
      lateStudents.push({
        id: stu.id,
        nis: stu.nis,
        fullName: stu.fullName,
        className,
        checkInTime: rec.checkInTime,
      });
    } else if (rec.status === 'SAKIT') sakit += 1;
    else if (rec.status === 'IZIN') izin += 1;
    else if (rec.status === 'DISPENSASI') dispensasi += 1;
    else if (rec.status === 'ALPA') alpa += 1;
  }

  const totalStudents = scopedStudents.length;
  const todayPercentage =
    totalStudents > 0 ? Number((((hadir + terlambat) / totalStudents) * 100).toFixed(2)) : 0;

  const recap = buildAttendanceRecap(db, {
    startDate: fourteenDaysAgo,
    endDate: today,
    classId: scopedClassId,
  });

  const lowAttendanceStudents = recap.rows
    .filter((r) => r.isBelowThreshold)
    .sort((a, b) => a.percentage - b.percentage)
    .slice(0, 10);

  const recentActivities = todayAttendances
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 12)
    .map((a) => {
      const stu = db.students.find((s) => s.id === a.studentId);
      const cls = classMap.get(a.classId);
      return {
        id: a.id,
        studentName: stu?.fullName ?? '-',
        nis: stu?.nis ?? '-',
        className: cls?.name ?? '-',
        status: a.status,
        checkInTime: a.checkInTime,
        checkOutTime: a.checkOutTime ?? null,
        method: a.method,
      };
    });

  res.json({
    today,
    readableDate: nowParts.readableDate,
    counts: {
      totalStudents,
      totalTeachers: db.teachers.length,
      totalClasses: scopedClassId ? 1 : db.classes.length,
      hadir,
      terlambat,
      sakit,
      izin,
      alpa,
      dispensasi,
      belumPresensi,
      sudahPresensi: totalStudents - belumPresensi,
      todayPercentage,
      pendingAbsenceRequests: db.absence_requests.filter(
        (r) => r.status === 'PENDING' && (!scopedClassId || r.classId === scopedClassId)
      ).length,
    },
    trend: recap.dailyTrend,
    classBreakdown: recap.classBreakdown,
    missingStudents: missingStudents.slice(0, 15),
    lateStudents: lateStudents.slice(0, 15),
    lowAttendanceStudents,
    recentActivities,
  });
});

app.get('/api/recap', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;
  const today = getJakartaNowParts().date;

  const startDate =
    typeof req.query.startDate === 'string' && req.query.startDate
      ? req.query.startDate
      : addDaysToDateString(today, -30);
  const endDate =
    typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : today;
  const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
  const gradeLevel = typeof req.query.gradeLevel === 'string' ? req.query.gradeLevel : undefined;
  let classId = typeof req.query.classId === 'string' ? req.query.classId : undefined;
  const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : undefined;
  const academicYearId =
    typeof req.query.academicYearId === 'string' ? req.query.academicYearId : undefined;

  if (user.role === 'WALI_KELAS') {
    if (classId && classId !== user.assignedClassId) {
      res.status(403).json({ error: 'Wali kelas hanya diizinkan melihat rekap kelas binaannya.' });
      return;
    }
    classId = user.assignedClassId ?? '__none__';
  }

  const summary = buildAttendanceRecap(db, {
    startDate,
    endDate,
    departmentId,
    gradeLevel,
    classId,
    studentId,
    academicYearId,
  });
  res.json(summary);
});

// ---------- NOTIFICATIONS ----------

app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.authUser!;
  const visible = db.notifications
    .filter((n) => {
      if (!n.targetRoles.includes(user.role)) return false;
      if (user.role === 'WALI_KELAS' && n.targetClassId && n.targetClassId !== user.assignedClassId) {
        return false;
      }
      return true;
    })
    .slice(0, 50)
    .map((n) => ({
      ...n,
      isRead: n.readByUserIds.includes(user.id),
    }));
  res.json(visible);
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const userId = req.authUser!.id;
  for (const n of db.notifications) {
    if (!n.readByUserIds.includes(userId)) {
      n.readByUserIds.push(userId);
    }
  }
  saveDb(db);
  res.json({ ok: true });
});

// ---------- ADMIN SETTINGS, USERS, AUDIT LOGS & BACKUP ----------

app.put('/api/settings', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const before = { ...db.attendance_settings };
  const body = req.body as Partial<typeof before>;
  db.attendance_settings = {
    ...before,
    schoolName: body.schoolName ? body.schoolName.trim() : before.schoolName,
    startTime: body.startTime ?? before.startTime,
    onTimeLimit: body.onTimeLimit ?? before.onTimeLimit,
    lateLimit: body.lateLimit ?? before.lateLimit,
    closeTime: body.closeTime ?? before.closeTime,
    checkOutStartTime: body.checkOutStartTime ?? before.checkOutStartTime,
    checkOutEndTime: body.checkOutEndTime ?? before.checkOutEndTime,
    effectiveDays: Array.isArray(body.effectiveDays) ? body.effectiveDays : before.effectiveDays,
    lateToleranceMinutes:
      typeof body.lateToleranceMinutes === 'number'
        ? body.lateToleranceMinutes
        : before.lateToleranceMinutes,
    lowAttendanceThreshold:
      typeof body.lowAttendanceThreshold === 'number'
        ? body.lowAttendanceThreshold
        : before.lowAttendanceThreshold,
    faceMatchThreshold:
      typeof body.faceMatchThreshold === 'number'
        ? body.faceMatchThreshold
        : before.faceMatchThreshold,
    livenessRequired:
      typeof body.livenessRequired === 'boolean' ? body.livenessRequired : before.livenessRequired,
    biometricRetentionDays:
      typeof body.biometricRetentionDays === 'number'
        ? body.biometricRetentionDays
        : before.biometricRetentionDays,
    whatsappGatewayEnabled:
      typeof body.whatsappGatewayEnabled === 'boolean'
        ? body.whatsappGatewayEnabled
        : before.whatsappGatewayEnabled,
    whatsappWebhookUrl:
      body.whatsappWebhookUrl !== undefined ? body.whatsappWebhookUrl.trim() : before.whatsappWebhookUrl,
    updatedAt: getJakartaNowParts().iso,
  };
  appendAuditLog(db, req.authUser!, 'UPDATE_SETTINGS', 'attendance_settings', 'default_settings', before, db.attendance_settings);
  saveDb(db);
  res.json(db.attendance_settings);
});

app.get('/api/users', requireAuth, requireRole(['SUPER_ADMIN']), (_req, res) => {
  const db = getDb();
  res.json(db.users.map((u) => sanitizeUser(u)));
});

app.post('/api/users', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { name, email, password, role, assignedClassId, teacherId } = req.body as {
    name?: string;
    email?: string;
    password?: string;
    role?: UserRole;
    assignedClassId?: string | null;
    teacherId?: string | null;
  };
  if (!name?.trim() || !email?.trim() || email.trim().length < 3 || /\s/.test(email.trim()) || !password || password.length < 8 || !role) {
    res.status(400).json({ error: 'Nama, username/email (min 3 karakter tanpa spasi), peran, dan kata sandi (min 8 karakter) wajib diisi.' });
    return;
  }
  const normalized = email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === normalized)) {
    res.status(409).json({ error: 'Username atau email sudah digunakan oleh akun lain.' });
    return;
  }
  const newUser = createStaffUserAccount({
    name,
    email: normalized,
    password,
    role,
    assignedClassId: assignedClassId ?? null,
    teacherId: teacherId ?? null,
  });
  db.users.push(newUser);
  appendAuditLog(db, req.authUser!, 'CREATE_USER', 'users', newUser.id, null, sanitizeUser(newUser));
  saveDb(db);
  res.status(201).json(sanitizeUser(newUser));
});

app.put('/api/users/:id', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idx = db.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    return;
  }
  const before = sanitizeUser(db.users[idx]);
  const { name, role, assignedClassId, teacherId, isActive, newPassword } = req.body as {
    name?: string;
    role?: UserRole;
    assignedClassId?: string | null;
    teacherId?: string | null;
    isActive?: boolean;
    newPassword?: string;
  };

  if (newPassword && newPassword.length < 8) {
    res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
    return;
  }

  db.users[idx] = {
    ...db.users[idx],
    name: name ? name.trim() : db.users[idx].name,
    role: role ?? db.users[idx].role,
    assignedClassId: assignedClassId !== undefined ? assignedClassId : db.users[idx].assignedClassId,
    teacherId: teacherId !== undefined ? teacherId : db.users[idx].teacherId,
    isActive: typeof isActive === 'boolean' ? isActive : db.users[idx].isActive,
    passwordHash: newPassword ? hashPassword(newPassword) : db.users[idx].passwordHash,
    updatedAt: getJakartaNowParts().iso,
  };
  appendAuditLog(db, req.authUser!, 'UPDATE_USER', 'users', before.id, before, sanitizeUser(db.users[idx]));
  saveDb(db);
  res.json(sanitizeUser(db.users[idx]));
});

app.get('/api/audit-logs', requireAuth, requireRole(['SUPER_ADMIN']), (_req, res) => {
  const db = getDb();
  res.json(db.audit_logs.slice(0, 300));
});

app.post('/api/admin/load-starter-data', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const result = resetAndLoadStarterSchoolData({
    userId: req.authUser!.id,
    userName: req.authUser!.name,
  });
  res.json(result);
});

app.get('/api/admin/backup', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  // Exclude password hashes from portable backups for security
  const safeSnapshot = {
    exportedAt: getJakartaNowParts().iso,
    exportedBy: req.authUser!.email,
    collections: {
      ...db,
      users: db.users.map((u) => sanitizeUser(u)),
    },
  };
  appendAuditLog(db, req.authUser!, 'BACKUP_EXPORT', 'system', 'backup', null, { exportedAt: safeSnapshot.exportedAt });
  saveDb(db);
  res.json(safeSnapshot);
});

app.post('/api/admin/restore', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const payload = req.body as { collections?: Partial<DatabaseSchema> };
  if (!payload?.collections || !Array.isArray(payload.collections.students)) {
    res.status(400).json({ error: 'Format berkas cadangan (backup) tidak valid.' });
    return;
  }
  const c = payload.collections;
  // Preserve current admin user credentials while restoring school operational collections
  db.students = c.students ?? db.students;
  db.teachers = c.teachers ?? db.teachers;
  db.classes = c.classes ?? db.classes;
  db.departments = c.departments ?? db.departments;
  db.academic_years = c.academic_years ?? db.academic_years;
  db.academic_calendars = c.academic_calendars ?? db.academic_calendars;
  db.attendance_settings = c.attendance_settings ?? db.attendance_settings;
  db.attendance_sessions = c.attendance_sessions ?? db.attendance_sessions;
  db.attendances = c.attendances ?? db.attendances;
  db.absence_requests = c.absence_requests ?? db.absence_requests;
  db.wali_kelas_notes = c.wali_kelas_notes ?? db.wali_kelas_notes;
  db.teaching_schedules = c.teaching_schedules ?? db.teaching_schedules;

  appendAuditLog(
    db,
    req.authUser!,
    'BACKUP_RESTORE',
    'system',
    'restore',
    null,
    { students: db.students.length, attendances: db.attendances.length },
    'Pemulihan data dari cadangan JSON'
  );
  saveDb(db);
  res.json({ ok: true, restoredStudents: db.students.length, restoredAttendances: db.attendances.length });
});

// ---------- STATIC MODELS & FRONTEND SERVING ----------

async function startServer(): Promise<void> {
  await initDatabase();
  const modelsPath = path.resolve(process.cwd(), 'node_modules/@vladmandic/face-api/model');
  if (fs.existsSync(modelsPath)) {
    app.use('/models', express.static(modelsPath));
  }

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    const distModels = path.join(distPath, 'models');
    if (fs.existsSync(distModels)) {
      app.use('/models', express.static(distModels));
    }
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMART PRESENSI server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SMART PRESENSI server:', err);
  process.exit(1);
});
