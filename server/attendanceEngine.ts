import type {
  AttendanceRecord,
  RecapStudentRow,
  RecapSummary,
  Student,
} from '../src/types/index.ts';
import { decryptEmbedding } from './crypto.ts';
import type { DatabaseSchema } from './db.ts';
import {
  getDayOfWeekFromDateString,
  getJakartaNowParts,
  listDateStringsBetween,
} from './time.ts';

export function computeEuclideanDistance(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return Number.POSITIVE_INFINITY;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function findBestFaceMatch(
  db: DatabaseSchema,
  probeEmbedding: number[],
  thresholdOverride?: number
): {
  matched: boolean;
  student: Student | null;
  distance: number;
  confidenceScore: number;
  thresholdUsed: number;
} {
  const threshold =
    typeof thresholdOverride === 'number' && !Number.isNaN(thresholdOverride)
      ? thresholdOverride
      : db.attendance_settings.faceMatchThreshold;

  let bestDistance = Number.POSITIVE_INFINITY;
  let bestStudent: Student | null = null;

  for (const tpl of db.face_templates) {
    const student = db.students.find((s) => s.id === tpl.studentId);
    if (!student || !student.isActive || student.biometricOptOut) continue;

    try {
      const storedEmbedding = decryptEmbedding(tpl.encryptedEmbedding);
      const dist = computeEuclideanDistance(probeEmbedding, storedEmbedding);
      if (dist < bestDistance) {
        bestDistance = dist;
        bestStudent = student;
      }
    } catch {
      // Skip corrupted template safely without exposing crypto details
      continue;
    }
  }

  const matched = Boolean(bestStudent && bestDistance <= threshold);
  // Convert Euclidean distance (0.0 ideal -> 1.0+ far) to intuitive 0-100 confidence score
  const confidenceScore = Number.isFinite(bestDistance)
    ? Math.max(0, Math.min(100, Math.round((1 - Math.min(bestDistance, 1)) * 100)))
    : 0;

  return {
    matched,
    student: matched ? bestStudent : null,
    distance: Number.isFinite(bestDistance) ? Number(bestDistance.toFixed(4)) : 99,
    confidenceScore,
    thresholdUsed: threshold,
  };
}

export function getEffectiveDatesInRange(
  db: DatabaseSchema,
  startDate: string,
  endDate: string
): string[] {
  const allDates = listDateStringsBetween(startDate, endDate);
  const calendarByDate = new Map(db.academic_calendars.map((ev) => [ev.date, ev]));
  const effectiveWeekdays = new Set(db.attendance_settings.effectiveDays);

  return allDates.filter((dateStr) => {
    const calEvent = calendarByDate.get(dateStr);
    if (calEvent) {
      return calEvent.isEffectiveDay;
    }
    const dow = getDayOfWeekFromDateString(dateStr);
    return effectiveWeekdays.has(dow);
  });
}

export function buildAttendanceRecap(
  db: DatabaseSchema,
  filters: {
    startDate: string;
    endDate: string;
    departmentId?: string;
    gradeLevel?: string;
    classId?: string;
    studentId?: string;
    academicYearId?: string;
  }
): RecapSummary {
  const jakartaToday = getJakartaNowParts().date;
  const clampedEnd = filters.endDate > jakartaToday ? jakartaToday : filters.endDate;
  const effectiveDates =
    filters.startDate <= clampedEnd
      ? getEffectiveDatesInRange(db, filters.startDate, clampedEnd)
      : [];

  const classMap = new Map(db.classes.map((c) => [c.id, c]));
  const deptMap = new Map(db.departments.map((d) => [d.id, d]));

  const filteredStudents = db.students.filter((s) => {
    if (!s.isActive) return false;
    if (filters.studentId && s.id !== filters.studentId) return false;
    if (filters.classId && s.classId !== filters.classId) return false;
    if (filters.departmentId && s.departmentId !== filters.departmentId) return false;
    if (filters.gradeLevel) {
      const cls = classMap.get(s.classId);
      if (!cls || cls.gradeLevel !== filters.gradeLevel) return false;
    }
    return true;
  });

  // Index attendance by studentId + date
  const attendanceLookup = new Map<string, AttendanceRecord>();
  for (const rec of db.attendances) {
    if (rec.date < filters.startDate || rec.date > clampedEnd) continue;
    if (filters.academicYearId && rec.academicYearId !== filters.academicYearId) continue;
    const key = `${rec.studentId}__${rec.date}`;
    const existing = attendanceLookup.get(key);
    if (!existing || rec.updatedAt >= existing.updatedAt) {
      attendanceLookup.set(key, rec);
    }
  }

  let totalHadir = 0;
  let totalTerlambat = 0;
  let totalSakit = 0;
  let totalIzin = 0;
  let totalAlpa = 0;
  let totalDispensasi = 0;

  const threshold = db.attendance_settings.lowAttendanceThreshold;

  const rows: RecapStudentRow[] = filteredStudents.map((stu) => {
    let hadir = 0;
    let terlambat = 0;
    let sakit = 0;
    let izin = 0;
    let alpa = 0;
    let dispensasi = 0;
    let studentEffectiveDays = 0;

    for (const dStr of effectiveDates) {
      if (stu.enrolledAt && dStr < stu.enrolledAt) {
        continue; // Student was not yet enrolled on this date
      }
      studentEffectiveDays += 1;
      const rec = attendanceLookup.get(`${stu.id}__${dStr}`);
      if (!rec) {
        // Past effective date with no record counts as Alpa unless today hasn't closed yet
        if (dStr < jakartaToday) {
          alpa += 1;
        }
        continue;
      }
      switch (rec.status) {
        case 'HADIR':
          hadir += 1;
          break;
        case 'TERLAMBAT':
          terlambat += 1;
          break;
        case 'SAKIT':
          sakit += 1;
          break;
        case 'IZIN':
          izin += 1;
          break;
        case 'DISPENSASI':
          dispensasi += 1;
          break;
        case 'ALPA':
          alpa += 1;
          break;
      }
    }

    const physicalPresent = hadir + terlambat;
    const percentage =
      studentEffectiveDays > 0
        ? Number(((physicalPresent / studentEffectiveDays) * 100).toFixed(2))
        : 0;

    totalHadir += hadir;
    totalTerlambat += terlambat;
    totalSakit += sakit;
    totalIzin += izin;
    totalAlpa += alpa;
    totalDispensasi += dispensasi;

    const cls = classMap.get(stu.classId);
    const dept = deptMap.get(stu.departmentId);

    return {
      studentId: stu.id,
      nis: stu.nis,
      nisn: stu.nisn,
      fullName: stu.fullName,
      classId: stu.classId,
      className: cls?.name ?? '-',
      departmentName: dept?.name ?? '-',
      hadir,
      terlambat,
      sakit,
      izin,
      alpa,
      dispensasi,
      effectiveDays: studentEffectiveDays,
      percentage,
      isBelowThreshold: studentEffectiveDays > 0 && percentage < threshold,
    };
  });

  const rowsWithEffective = rows.filter((r) => r.effectiveDays > 0);
  const averagePercentage =
    rowsWithEffective.length > 0
      ? Number(
          (
            rowsWithEffective.reduce((acc, r) => acc + r.percentage, 0) /
            rowsWithEffective.length
          ).toFixed(2)
        )
      : 0;

  // Daily trend over effective dates
  const dailyTrend = effectiveDates.map((dStr) => {
    let hadir = 0;
    let terlambat = 0;
    let sakit = 0;
    let izin = 0;
    let alpa = 0;
    let eligibleCount = 0;

    for (const stu of filteredStudents) {
      if (stu.enrolledAt && dStr < stu.enrolledAt) continue;
      eligibleCount += 1;
      const rec = attendanceLookup.get(`${stu.id}__${dStr}`);
      if (!rec) {
        if (dStr < jakartaToday) alpa += 1;
        continue;
      }
      if (rec.status === 'HADIR') hadir += 1;
      else if (rec.status === 'TERLAMBAT') terlambat += 1;
      else if (rec.status === 'SAKIT') sakit += 1;
      else if (rec.status === 'IZIN') izin += 1;
      else if (rec.status === 'ALPA') alpa += 1;
    }

    const percentage =
      eligibleCount > 0
        ? Number((((hadir + terlambat) / eligibleCount) * 100).toFixed(1))
        : 0;

    return {
      date: dStr,
      label: dStr.slice(5), // MM-DD
      hadir,
      terlambat,
      sakit,
      izin,
      alpa,
      percentage,
    };
  });

  // Class breakdown
  const groupedByClass = new Map<string, RecapStudentRow[]>();
  for (const row of rows) {
    const arr = groupedByClass.get(row.classId) ?? [];
    arr.push(row);
    groupedByClass.set(row.classId, arr);
  }

  const classBreakdown = Array.from(groupedByClass.entries()).map(([classId, classRows]) => {
    const cls = classMap.get(classId);
    const valid = classRows.filter((r) => r.effectiveDays > 0);
    const pct =
      valid.length > 0
        ? Number(
            (valid.reduce((acc, r) => acc + r.percentage, 0) / valid.length).toFixed(1)
          )
        : 0;
    return {
      classId,
      className: cls?.name ?? classId,
      percentage: pct,
      totalStudents: classRows.length,
    };
  });

  return {
    startDate: filters.startDate,
    endDate: clampedEnd,
    effectiveDaysInRange: effectiveDates.length,
    averagePercentage,
    totalHadir,
    totalTerlambat,
    totalSakit,
    totalIzin,
    totalAlpa,
    totalDispensasi,
    rows,
    dailyTrend,
    classBreakdown,
  };
}
