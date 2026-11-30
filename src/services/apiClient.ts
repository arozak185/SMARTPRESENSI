import type {
  AbsenceRequest,
  AcademicCalendarEvent,
  AcademicYear,
  AppNotification,
  AttendanceMode,
  AttendanceRecord,
  AttendanceSession,
  AttendanceSettings,
  AttendanceStatus,
  AuditLog,
  Department,
  FaceTemplateSummary,
  RecapSummary,
  SchoolClass,
  Student,
  Teacher,
  TeachingSchedule,
  UserAccount,
  UserRole,
  WaliKelasNote,
} from '../types/index';

// Strict in-memory token store (never written to localStorage or sessionStorage)
let authTokenInMemory: string | null = null;

export function setAuthToken(token: string | null): void {
  authTokenInMemory = token;
}

export function getAuthToken(): string | null {
  return authTokenInMemory;
}

async function apiRequest<T>(path: string, options: RequestInit = {}, attempt = 0): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authTokenInMemory) {
    headers.set('Authorization', `Bearer ${authTokenInMemory}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  if (!isJson && (res.status === 404 || res.status === 502 || res.status === 503) && attempt === 0) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return apiRequest<T>(path, options, 1);
  }

  const data = (isJson ? await res.json().catch(() => ({})) : {}) as T & {
    error?: string;
    message?: string;
  };

  if (!res.ok) {
    const fallbackMessage =
      res.status === 404 && !isJson
        ? 'Server API tidak merespons (404). Tunggu beberapa detik lalu muat ulang halaman, atau pastikan Anda membuka URL aplikasi Dev/Publish terbaru.'
        : `Permintaan gagal (${res.status})`;
    const err = new Error(data.error || data.message || fallbackMessage) as Error & {
      status?: number;
      payload?: unknown;
    };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

export interface ServerJakartaTime {
  date: string;
  time: string;
  iso: string;
  dayOfWeek: number;
  readableDate: string;
}

export interface KioskStatusResponse {
  schoolName: string;
  serverTimeJakarta: ServerJakartaTime;
  settings: {
    startTime: string;
    onTimeLimit: string;
    lateLimit: string;
    closeTime: string;
    checkOutStartTime: string;
    checkOutEndTime: string;
    lateToleranceMinutes: number;
    faceMatchThreshold: number;
    livenessRequired: boolean;
  };
  todaySummary: {
    datangCount: number;
    pulangCount: number;
  };
}

export interface FaceRecognizeResponse {
  matched: boolean;
  duplicate: boolean;
  mode: AttendanceMode;
  distance: number;
  confidenceScore: number;
  student: {
    id: string;
    nis: string;
    fullName: string;
    className: string;
    photoUrl: string;
  };
  record: AttendanceRecord;
}

export interface MasterOverviewResponse {
  departments: Department[];
  classes: SchoolClass[];
  academicYears: AcademicYear[];
  academicCalendars: AcademicCalendarEvent[];
  attendanceSettings: AttendanceSettings;
  attendanceSessions: AttendanceSession[];
  teachers: Teacher[];
  teachingSchedules: TeachingSchedule[];
  serverTimeJakarta: ServerJakartaTime;
}

export interface DashboardResponse {
  today: string;
  readableDate: string;
  counts: {
    totalStudents: number;
    totalTeachers: number;
    totalClasses: number;
    hadir: number;
    terlambat: number;
    sakit: number;
    izin: number;
    alpa: number;
    dispensasi: number;
    belumPresensi: number;
    sudahPresensi: number;
    todayPercentage: number;
    pendingAbsenceRequests: number;
  };
  trend: Array<{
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
  missingStudents: Array<{ id: string; nis: string; fullName: string; className: string }>;
  lateStudents: Array<{
    id: string;
    nis: string;
    fullName: string;
    className: string;
    checkInTime: string | null;
  }>;
  lowAttendanceStudents: Array<{
    studentId: string;
    nis: string;
    fullName: string;
    className: string;
    percentage: number;
    alpa: number;
    terlambat: number;
  }>;
  recentActivities: Array<{
    id: string;
    studentName: string;
    nis: string;
    className: string;
    status: AttendanceStatus;
    checkInTime: string | null;
    checkOutTime: string | null;
    method: string;
  }>;
}

export const apiClient = {
  getKioskStatus: () => apiRequest<KioskStatusResponse>('/api/kiosk/status'),

  kioskFaceRecognize: (payload: {
    embedding: number[];
    mode: AttendanceMode;
    livenessVerified: boolean;
    livenessChallenge: string;
  }) =>
    apiRequest<FaceRecognizeResponse>('/api/kiosk/face-recognize', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getBootstrapStatus: () =>
    apiRequest<{
      needsSetup: boolean;
      schoolName: string;
      serverTimeJakarta: ServerJakartaTime;
    }>('/api/auth/bootstrap-status'),

  bootstrapAdmin: (payload: {
    name: string;
    email: string;
    password: string;
    includeStarterData: boolean;
  }) =>
    apiRequest<{ token: string; user: UserAccount }>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (email: string, password: string) =>
    apiRequest<{ token: string; user: UserAccount }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  getMe: () =>
    apiRequest<{ user: UserAccount; serverTimeJakarta: ServerJakartaTime }>('/api/auth/me'),

  getMasterOverview: () => apiRequest<MasterOverviewResponse>('/api/master/overview'),
  getDashboard: () => apiRequest<DashboardResponse>('/api/dashboard'),

  // Departments
  createDepartment: (payload: Partial<Department>) =>
    apiRequest<Department>('/api/departments', { method: 'POST', body: JSON.stringify(payload) }),
  updateDepartment: (id: string, payload: Partial<Department>) =>
    apiRequest<Department>(`/api/departments/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteDepartment: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/departments/${id}`, { method: 'DELETE' }),

  // Classes
  createClass: (payload: Partial<SchoolClass>) =>
    apiRequest<SchoolClass>('/api/classes', { method: 'POST', body: JSON.stringify(payload) }),
  updateClass: (id: string, payload: Partial<SchoolClass>) =>
    apiRequest<SchoolClass>(`/api/classes/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteClass: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/classes/${id}`, { method: 'DELETE' }),

  // Academic years & calendars
  createAcademicYear: (payload: Partial<AcademicYear>) =>
    apiRequest<AcademicYear>('/api/academic-years', { method: 'POST', body: JSON.stringify(payload) }),
  updateAcademicYear: (id: string, payload: Partial<AcademicYear>) =>
    apiRequest<AcademicYear>(`/api/academic-years/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  createCalendarEvent: (payload: Partial<AcademicCalendarEvent>) =>
    apiRequest<AcademicCalendarEvent>('/api/academic-calendars', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteCalendarEvent: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/academic-calendars/${id}`, { method: 'DELETE' }),

  // Teachers & schedules
  createTeacher: (payload: Partial<Teacher>) =>
    apiRequest<Teacher>('/api/teachers', { method: 'POST', body: JSON.stringify(payload) }),
  updateTeacher: (id: string, payload: Partial<Teacher>) =>
    apiRequest<Teacher>(`/api/teachers/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteTeacher: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/teachers/${id}`, { method: 'DELETE' }),
  createSchedule: (payload: Partial<TeachingSchedule>) =>
    apiRequest<TeachingSchedule>('/api/teaching-schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSchedule: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/teaching-schedules/${id}`, { method: 'DELETE' }),

  // Students
  getStudents: (classId?: string) =>
    apiRequest<Student[]>(classId ? `/api/students?classId=${encodeURIComponent(classId)}` : '/api/students'),
  createStudent: (payload: Partial<Student>) =>
    apiRequest<Student>('/api/students', { method: 'POST', body: JSON.stringify(payload) }),
  importStudents: (rows: Array<Partial<Student> & { className?: string; departmentCode?: string }>) =>
    apiRequest<{ imported: number; skipped: number }>('/api/students/import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    }),
  updateStudent: (id: string, payload: Partial<Student>) =>
    apiRequest<Student>(`/api/students/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteStudent: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/students/${id}`, { method: 'DELETE' }),

  // Face recognition & templates
  getFaceTemplates: () => apiRequest<FaceTemplateSummary[]>('/api/face-templates'),
  registerFaceTemplate: (payload: {
    studentId: string;
    embedding: number[];
    sampleCount: number;
    qualityAverage: number;
    previewPhotoDataUrl?: string;
  }) =>
    apiRequest<FaceTemplateSummary>('/api/face-templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteFaceTemplate: (studentId: string) =>
    apiRequest<{ ok: boolean }>(`/api/face-templates/${studentId}`, { method: 'DELETE' }),
  testFaceMatch: (embedding: number[], threshold?: number) =>
    apiRequest<{
      matched: boolean;
      distance: number;
      confidenceScore: number;
      thresholdUsed: number;
      student: { id: string; nis: string; fullName: string; className: string } | null;
    }>('/api/face-templates/test-match', {
      method: 'POST',
      body: JSON.stringify({ embedding, threshold }),
    }),
  recognizeFaceAttendance: (payload: {
    embedding: number[];
    mode: AttendanceMode;
    livenessVerified: boolean;
    livenessChallenge: string;
  }) =>
    apiRequest<FaceRecognizeResponse>('/api/attendance/face-recognize', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Attendances
  getAttendances: (date: string, classId?: string) => {
    const params = new URLSearchParams({ date });
    if (classId) params.set('classId', classId);
    return apiRequest<AttendanceRecord[]>(`/api/attendances?${params.toString()}`);
  },
  recordManualAttendance: (payload: {
    studentId: string;
    date: string;
    status: AttendanceStatus;
    reason: string;
    checkInTime?: string;
    checkOutTime?: string;
  }) =>
    apiRequest<AttendanceRecord>('/api/attendances/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Absence requests
  getAbsenceRequests: () => apiRequest<AbsenceRequest[]>('/api/absence-requests'),
  createAbsenceRequest: (payload: {
    studentId: string;
    date: string;
    type: 'SAKIT' | 'IZIN' | 'DISPENSASI';
    reason: string;
    attachmentNote?: string;
  }) =>
    apiRequest<AbsenceRequest>('/api/absence-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  verifyAbsenceRequest: (id: string, decision: 'APPROVED' | 'REJECTED', verificationNote: string) =>
    apiRequest<AbsenceRequest>(`/api/absence-requests/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ decision, verificationNote }),
    }),

  // Wali kelas notes
  getWaliNotes: () => apiRequest<WaliKelasNote[]>('/api/wali-notes'),
  createWaliNote: (payload: {
    studentId: string;
    category: 'PEMBINAAN' | 'PERINGATAN' | 'KONSELING' | 'APRESIASI';
    note: string;
    followUpDate?: string;
  }) =>
    apiRequest<WaliKelasNote>('/api/wali-notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Recap & Reports
  getRecap: (params: {
    startDate: string;
    endDate: string;
    departmentId?: string;
    gradeLevel?: string;
    classId?: string;
    studentId?: string;
    academicYearId?: string;
  }) => {
    const qs = new URLSearchParams({
      startDate: params.startDate,
      endDate: params.endDate,
    });
    if (params.departmentId) qs.set('departmentId', params.departmentId);
    if (params.gradeLevel) qs.set('gradeLevel', params.gradeLevel);
    if (params.classId) qs.set('classId', params.classId);
    if (params.studentId) qs.set('studentId', params.studentId);
    if (params.academicYearId) qs.set('academicYearId', params.academicYearId);
    return apiRequest<RecapSummary>(`/api/recap?${qs.toString()}`);
  },

  // Notifications
  getNotifications: () =>
    apiRequest<Array<AppNotification & { isRead: boolean }>>('/api/notifications'),
  markAllNotificationsRead: () =>
    apiRequest<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),

  // Settings, users, audit & backup
  getStorageStatus: () =>
    apiRequest<{
      storageMode: 'SUPABASE_POSTGRESQL' | 'SERVER_LOCAL_JSON';
      postgresConfigured: boolean;
      postgresConnected: boolean;
      postgresHostSummary: string | null;
      postgresErrorSummary: string | null;
    }>('/api/system/storage-status'),
  updateSettings: (payload: Partial<AttendanceSettings>) =>
    apiRequest<AttendanceSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getUsers: () => apiRequest<UserAccount[]>('/api/users'),
  createUser: (payload: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    assignedClassId?: string | null;
    teacherId?: string | null;
  }) => apiRequest<UserAccount>('/api/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (
    id: string,
    payload: {
      name?: string;
      role?: UserRole;
      assignedClassId?: string | null;
      teacherId?: string | null;
      isActive?: boolean;
      newPassword?: string;
    }
  ) => apiRequest<UserAccount>(`/api/users/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  getAuditLogs: () => apiRequest<AuditLog[]>('/api/audit-logs'),
  loadStarterData: () =>
    apiRequest<{ summary: string }>('/api/admin/load-starter-data', { method: 'POST' }),
  downloadBackup: () => apiRequest<unknown>('/api/admin/backup'),
  restoreBackup: (payload: unknown) =>
    apiRequest<{ ok: boolean; restoredStudents: number; restoredAttendances: number }>(
      '/api/admin/restore',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
};
