import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  ExternalLink,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { NavKey } from '../components/AppShell';
import { useToast } from '../hooks/useToast';
import { apiClient, type KioskStatusResponse } from '../services/apiClient';
import {
  analyzeVideoFrame,
  drawFaceOverlay,
  ensureFaceModelsLoaded,
  type FaceAnalysisResult,
  type LivenessChallengeType,
} from '../services/faceRecognitionService';
import type { AttendanceMode, AttendanceRecord } from '../types/index';
import { STATUS_STYLES } from '../utils/jakartaTime';

interface PresensiWajahPageProps {
  onNavigate?: (nav: NavKey) => void;
  standalone?: boolean;
  onExitStandalone?: () => void;
  onOpenStandalone?: () => void;
}

const CHALLENGES: Array<{ type: LivenessChallengeType; instruction: string }> = [
  { type: 'BERKEDIP', instruction: 'Silakan BERKEDIP satu kali secara alami' },
  { type: 'NOLEH_KIRI', instruction: 'Silakan TOLEHKAN wajah sedikit ke KIRI' },
  { type: 'NOLEH_KANAN', instruction: 'Silakan TOLEHKAN wajah sedikit ke KANAN' },
];

function formatLiveJakartaClock(): { dateText: string; timeText: string } {
  const now = new Date();
  const dateText = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
  const timeText = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .format(now)
    .replace(/\./g, ':');
  return { dateText, timeText };
}

export function PresensiWajahPage({
  onNavigate,
  standalone = false,
  onExitStandalone,
  onOpenStandalone,
}: PresensiWajahPageProps) {
  const { showToast } = useToast();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanningRef = useRef(false);
  const submittingRef = useRef(false);
  const modeInitializedRef = useRef(false);

  const [kioskStatus, setKioskStatus] = useState<KioskStatusResponse | null>(null);
  const [liveClock, setLiveClock] = useState(formatLiveJakartaClock);
  const [attendanceMode, setAttendanceMode] = useState<AttendanceMode>('DATANG');

  const [modelsReady, setModelsReady] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceDetected, setFaceDetected] = useState(false);
  const [statusHint, setStatusHint] = useState('Menyiapkan kamera dan model pengenalan wajah...');
  const [challengeIdx, setChallengeIdx] = useState(() =>
    Math.floor(Math.random() * CHALLENGES.length)
  );
  const [livenessPassed, setLivenessPassed] = useState(false);
  const [blinkBaselineHigh, setBlinkBaselineHigh] = useState(false);

  const [lastResult, setLastResult] = useState<{
    kind: 'success' | 'duplicate' | 'error';
    mode: AttendanceMode;
    message: string;
    student?: {
      id: string;
      nis: string;
      fullName: string;
      className: string;
      photoUrl: string;
    };
    record?: AttendanceRecord;
    confidenceScore?: number;
  } | null>(null);

  const refreshKioskStatus = useCallback(async () => {
    try {
      const data = await apiClient.getKioskStatus();
      setKioskStatus(data);
      if (!modeInitializedRef.current) {
        modeInitializedRef.current = true;
        const currentHHMM = data.serverTimeJakarta.time.slice(0, 5);
        if (currentHHMM >= data.settings.checkOutStartTime) {
          setAttendanceMode('PULANG');
        } else {
          setAttendanceMode('DATANG');
        }
      }
    } catch {
      // Ignore silent polling errors
    }
  }, []);

  useEffect(() => {
    void refreshKioskStatus();
    const statusTimer = window.setInterval(() => void refreshKioskStatus(), 30000);
    const clockTimer = window.setInterval(() => setLiveClock(formatLiveJakartaClock()), 1000);
    return () => {
      window.clearInterval(statusTimer);
      window.clearInterval(clockTimer);
    };
  }, [refreshKioskStatus]);

  const settings = kioskStatus?.settings;
  const livenessRequired = settings?.livenessRequired ?? true;
  const activeChallenge = CHALLENGES[challengeIdx];

  const stopCamera = useCallback(() => {
    scanningRef.current = false;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setCameraLoading(true);
    setStatusHint('Menghubungkan kamera dan memuat model pengenalan wajah...');
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Browser tidak mendukung akses kamera atau memerlukan HTTPS');
      }

      const modelsPromise = ensureFaceModelsLoaded().then(() => setModelsReady(true));

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
      await modelsPromise;
      setLivenessPassed(false);
      setBlinkBaselineHigh(false);
      setStatusHint('Hadapkan wajah Anda ke area pemindaian kamera.');
    } catch (err) {
      stopCamera();
      setCameraError(
        err instanceof Error
          ? `Akses kamera tidak tersedia (${err.message}). Gunakan Presensi Manual jika perangkat tidak memiliki kamera.`
          : 'Kamera gagal diaktifkan.'
      );
      setStatusHint('Kamera tidak aktif.');
    } finally {
      setCameraLoading(false);
    }
  }, [stopCamera]);

  useEffect(() => {
    if (cameraActive && streamRef.current && videoRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraActive]);

  useEffect(() => {
    void startCamera();
    return () => {
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  const submitRecognition = useCallback(
    async (embedding: number[], verifiedLiveness: boolean, challengeName: string) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setStatusHint(
        attendanceMode === 'PULANG'
          ? 'Memverifikasi presensi pulang dengan server...'
          : 'Mencocokkan vektor embedding presensi datang dengan server...'
      );

      try {
        const res = standalone
          ? await apiClient.kioskFaceRecognize({
              embedding,
              mode: attendanceMode,
              livenessVerified: verifiedLiveness,
              livenessChallenge: challengeName,
            })
          : await apiClient.recognizeFaceAttendance({
              embedding,
              mode: attendanceMode,
              livenessVerified: verifiedLiveness,
              livenessChallenge: challengeName,
            });

        const message =
          attendanceMode === 'PULANG'
            ? `Presensi PULANG tercatat pukul ${res.record.checkOutTime} WIB.`
            : `Presensi DATANG (${res.record.status}) tercatat pukul ${res.record.checkInTime} WIB.`;

        setLastResult({
          kind: 'success',
          mode: attendanceMode,
          message,
          student: res.student,
          record: res.record,
          confidenceScore: res.confidenceScore,
        });
        showToast(
          attendanceMode === 'PULANG'
            ? `Presensi Pulang Berhasil: ${res.student.fullName}`
            : `Presensi Datang Berhasil: ${res.student.fullName}`,
          `${res.student.className} · ${attendanceMode === 'PULANG' ? res.record.checkOutTime : res.record.status}`,
          'success'
        );
        void refreshKioskStatus();
      } catch (err) {
        const typedErr = err as Error & {
          status?: number;
          payload?: {
            duplicate?: boolean;
            message?: string;
            student?: {
              id: string;
              nis: string;
              fullName: string;
              className: string;
              photoUrl: string;
            };
            record?: AttendanceRecord;
          };
        };
        if (typedErr.status === 409 && typedErr.payload?.duplicate) {
          setLastResult({
            kind: 'duplicate',
            mode: attendanceMode,
            message: typedErr.payload.message || typedErr.message,
            student: typedErr.payload.student,
            record: typedErr.payload.record,
          });
          showToast('Presensi Ganda Dicegah', typedErr.message, 'info');
        } else {
          setLastResult({
            kind: 'error',
            mode: attendanceMode,
            message: typedErr.message || 'Wajah tidak cocok dengan data siswa terdaftar.',
            student: typedErr.payload?.student,
          });
        }
      } finally {
        setTimeout(() => {
          submittingRef.current = false;
          setLivenessPassed(false);
          setBlinkBaselineHigh(false);
          setChallengeIdx((prev) => (prev + 1) % CHALLENGES.length);
          setStatusHint('Siap memindai siswa berikutnya...');
        }, 3200);
      }
    },
    [attendanceMode, refreshKioskStatus, showToast, standalone]
  );

  // Continuous CV detection loop
  useEffect(() => {
    if (!cameraActive || !modelsReady) return;
    scanningRef.current = true;
    let rafTimer: number;

    const runStep = async () => {
      if (!scanningRef.current || !videoRef.current || !canvasRef.current) return;
      const video = videoRef.current;

      if (video.readyState >= 2) {
        try {
          const analysis: FaceAnalysisResult = await analyzeVideoFrame(video, {
            useTinyDetector: true,
          });
          drawFaceOverlay(
            canvasRef.current,
            video.videoWidth || 640,
            video.videoHeight || 480,
            analysis,
            true
          );
          setFaceDetected(analysis.detected);

          if (!analysis.detected) {
            setStatusHint('Arahkan wajah ke dalam bingkai pemindaian.');
          } else if (!analysis.qualityOk) {
            setStatusHint(analysis.qualityReason);
          } else if (!submittingRef.current && analysis.embedding) {
            if (!livenessRequired) {
              await submitRecognition(analysis.embedding, false, 'DISABLED_IN_SETTINGS');
            } else if (!livenessPassed) {
              if (activeChallenge.type === 'BERKEDIP') {
                if (analysis.earAverage > 0.27) {
                  setBlinkBaselineHigh(true);
                  setStatusHint('Wajah terdeteksi. Sekarang kedipkan mata Anda...');
                } else if (blinkBaselineHigh && analysis.earAverage < 0.23) {
                  setLivenessPassed(true);
                  setStatusHint('Liveness terverifikasi! Memproses pencocokan...');
                  await submitRecognition(analysis.embedding, true, activeChallenge.type);
                } else {
                  setStatusHint(activeChallenge.instruction);
                }
              } else if (activeChallenge.type === 'NOLEH_KIRI') {
                if (analysis.yawRatio > 1.35 || analysis.yawRatio < 0.7) {
                  setLivenessPassed(true);
                  setStatusHint('Gerakan kepala terverifikasi! Mencocokkan wajah...');
                  await submitRecognition(analysis.embedding, true, activeChallenge.type);
                } else {
                  setStatusHint(activeChallenge.instruction);
                }
              } else if (activeChallenge.type === 'NOLEH_KANAN') {
                if (analysis.yawRatio < 0.72 || analysis.yawRatio > 1.35) {
                  setLivenessPassed(true);
                  setStatusHint('Gerakan kepala terverifikasi! Mencocokkan wajah...');
                  await submitRecognition(analysis.embedding, true, activeChallenge.type);
                } else {
                  setStatusHint(activeChallenge.instruction);
                }
              }
            }
          }
        } catch {
          // Ignore single-frame CV errors
        }
      }

      if (scanningRef.current) {
        rafTimer = window.setTimeout(() => void runStep(), 220);
      }
    };

    void runStep();
    return () => {
      scanningRef.current = false;
      window.clearTimeout(rafTimer);
    };
  }, [
    cameraActive,
    modelsReady,
    livenessRequired,
    livenessPassed,
    blinkBaselineHigh,
    activeChallenge,
    submitRecognition,
  ]);

  const kioskLink = `${window.location.origin}/presensi`;

  const handleCopyKioskLink = async () => {
    try {
      await navigator.clipboard.writeText(kioskLink);
      showToast('Link Kios Disalin', kioskLink, 'success');
    } catch {
      showToast('Link Kios Siap', `Akses langsung di ${kioskLink}`, 'info');
    }
  };

  const mainBody = (
    <div className="space-y-5">
      {/* Mode Selector + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        {!standalone ? (
          <div>
            <h2 className="text-xl font-bold text-slate-900">Kios Presensi Face Recognition</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Presensi Datang &amp; Pulang berbasis Face Recognition · Waktu server Asia/Jakarta
            </p>
          </div>
        ) : (
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Pemindaian Wajah Siswa — Datang &amp; Pulang
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih jenis presensi di bawah, lalu hadapkan wajah ke kamera untuk pencatatan otomatis
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {!standalone && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyKioskLink()}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin Link Kios (/presensi)</span>
              </button>
              {onOpenStandalone && (
                <button
                  type="button"
                  onClick={onOpenStandalone}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold rounded-lg whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Kios Mandiri</span>
                </button>
              )}
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('piket-manual')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg whitespace-nowrap"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>Presensi Manual</span>
                </button>
              )}
            </>
          )}
          {cameraActive ? (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-red-200 bg-red-50 text-red-700 text-xs font-semibold rounded-lg whitespace-nowrap"
            >
              <CameraOff className="w-4 h-4" />
              <span>Hentikan Kamera</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startCamera()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-lg whitespace-nowrap"
            >
              <Camera className="w-4 h-4" />
              <span>Aktifkan Kamera</span>
            </button>
          )}
        </div>
      </div>

      {/* Presensi Datang / Pulang Segmented Switch */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            setAttendanceMode('DATANG');
            setLivenessPassed(false);
            setBlinkBaselineHigh(false);
          }}
          className={`flex items-center justify-between p-4 rounded-xl border text-left transition-all ${
            attendanceMode === 'DATANG'
              ? 'bg-[#0B1D3A] text-white border-[#0B1D3A] shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                attendanceMode === 'DATANG'
                  ? 'bg-[#1D4ED8] text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              <LogIn className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold">Presensi Datang</div>
              <div
                className={`text-xs font-mono tabular-nums mt-0.5 ${
                  attendanceMode === 'DATANG' ? 'text-blue-200' : 'text-slate-500'
                }`}
              >
                {settings ? `${settings.startTime} – ${settings.closeTime} WIB` : '06:00 – 11:00 WIB'}
              </div>
            </div>
          </div>
          {kioskStatus && (
            <div className="text-right">
              <div
                className={`text-lg font-bold font-mono tabular-nums ${
                  attendanceMode === 'DATANG' ? 'text-white' : 'text-slate-900'
                }`}
              >
                {kioskStatus.todaySummary.datangCount}
              </div>
              <div
                className={`text-[11px] ${
                  attendanceMode === 'DATANG' ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                Tercatat hari ini
              </div>
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setAttendanceMode('PULANG');
            setLivenessPassed(false);
            setBlinkBaselineHigh(false);
          }}
          className={`flex items-center justify-between p-4 rounded-xl border text-left transition-all ${
            attendanceMode === 'PULANG'
              ? 'bg-[#0B1D3A] text-white border-[#0B1D3A] shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                attendanceMode === 'PULANG'
                  ? 'bg-[#1D4ED8] text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              <LogOut className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold">Presensi Pulang</div>
              <div
                className={`text-xs font-mono tabular-nums mt-0.5 ${
                  attendanceMode === 'PULANG' ? 'text-blue-200' : 'text-slate-500'
                }`}
              >
                {settings
                  ? `${settings.checkOutStartTime} – ${settings.checkOutEndTime} WIB`
                  : '12:00 – 18:00 WIB'}
              </div>
            </div>
          </div>
          {kioskStatus && (
            <div className="text-right">
              <div
                className={`text-lg font-bold font-mono tabular-nums ${
                  attendanceMode === 'PULANG' ? 'text-white' : 'text-slate-900'
                }`}
              >
                {kioskStatus.todaySummary.pulangCount}
              </div>
              <div
                className={`text-[11px] ${
                  attendanceMode === 'PULANG' ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                Tercatat hari ini
              </div>
            </div>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Camera Feed */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-3 text-slate-600">
              <span>
                Mode Aktif:{' '}
                <strong className="text-[#1D4ED8]">
                  {attendanceMode === 'PULANG' ? 'PRESENSI PULANG' : 'PRESENSI DATANG'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Deteksi:{' '}
                <strong className={faceDetected ? 'text-emerald-700' : 'text-slate-800'}>
                  {faceDetected ? 'Wajah Terdeteksi' : 'Menunggu Wajah'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Liveness:{' '}
                <strong className={livenessRequired ? 'text-blue-700' : 'text-amber-700'}>
                  {livenessRequired ? 'Aktif' : 'Nonaktif'}
                </strong>
              </span>
            </div>
            {settings && (
              <span className="font-mono tabular-nums text-slate-500">
                Ambang: {settings.faceMatchThreshold}
              </span>
            )}
          </div>

          <div className="relative aspect-[4/3] w-full bg-slate-950 rounded-lg overflow-hidden flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover -scale-x-100 ${
                cameraActive && !cameraError ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            />
            <canvas
              ref={canvasRef}
              className={`absolute inset-0 w-full h-full pointer-events-none ${
                cameraActive && !cameraError ? 'opacity-100' : 'opacity-0'
              }`}
            />
            {cameraActive && !cameraError && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-56 h-68 sm:w-64 sm:h-80 border-2 border-dashed border-white/40 rounded-2xl" />
              </div>
            )}
            {cameraLoading && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center text-xs text-slate-200 p-6 space-y-2">
                <Camera className="w-8 h-8 text-blue-400" />
                <p>Menghubungkan kamera dan memuat model deteksi wajah...</p>
              </div>
            )}
            {cameraError && (
              <div className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3 text-slate-200">
                <CameraOff className="w-10 h-10 mx-auto text-slate-400" />
                <p className="text-sm font-medium">{cameraError}</p>
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="px-3.5 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-lg"
                  >
                    Coba Aktifkan Lagi
                  </button>
                  {!standalone && onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('piket-manual')}
                      className="px-3.5 py-2 bg-white text-slate-900 text-xs font-semibold rounded-lg"
                    >
                      Gunakan Presensi Manual
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-xs">
              <div className="font-semibold text-slate-900">{statusHint}</div>
              {livenessRequired ? (
                <div className="text-slate-600 mt-0.5">
                  Tantangan acak: <strong>{activeChallenge.instruction}</strong>
                </div>
              ) : (
                <div className="text-amber-700 mt-0.5">
                  Verifikasi liveness dinonaktifkan oleh admin. Gunakan presensi manual bila ragu.
                </div>
              )}
            </div>
            {livenessRequired && (
              <button
                type="button"
                onClick={() => {
                  setChallengeIdx((prev) => (prev + 1) % CHALLENGES.length);
                  setBlinkBaselineHigh(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Ganti Tantangan</span>
              </button>
            )}
          </div>
        </div>

        {/* Result & Policy Panel */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Hasil Identifikasi Siswa</h3>

            {!lastResult ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 rounded-lg">
                <UserCheck className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  Menunggu pemindaian wajah siswa terdaftar untuk{' '}
                  <strong>{attendanceMode === 'PULANG' ? 'Presensi Pulang' : 'Presensi Datang'}</strong>.
                </p>
              </div>
            ) : (
              <div
                className={`p-4 rounded-lg border space-y-3 ${
                  lastResult.kind === 'success'
                    ? 'bg-emerald-50 border-emerald-200'
                    : lastResult.kind === 'duplicate'
                      ? 'bg-amber-50 border-amber-200'
                      : 'bg-red-50 border-red-200'
                }`}
              >
                <div className="flex items-start gap-3">
                  {lastResult.kind === 'success' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        lastResult.kind === 'duplicate' ? 'text-amber-700' : 'text-red-700'
                      }`}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900">
                      {lastResult.kind === 'success'
                        ? lastResult.mode === 'PULANG'
                          ? 'Presensi Pulang Berhasil'
                          : 'Presensi Datang Berhasil'
                        : lastResult.kind === 'duplicate'
                          ? 'Sudah Tercatat Hari Ini'
                          : 'Identifikasi / Pencatatan Gagal'}
                    </div>
                    <p className="text-xs text-slate-700 mt-0.5">{lastResult.message}</p>
                  </div>
                </div>

                {lastResult.student && (
                  <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex items-center gap-3.5">
                    {lastResult.student.photoUrl ? (
                      <img
                        src={lastResult.student.photoUrl}
                        alt={lastResult.student.fullName}
                        className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-lg bg-[#0B1D3A] text-white flex items-center justify-center font-bold text-lg shrink-0">
                        {lastResult.student.fullName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 text-xs space-y-1">
                      <div className="font-bold text-sm text-slate-900 truncate">
                        {lastResult.student.fullName}
                      </div>
                      <div className="font-mono tabular-nums text-slate-600">
                        NIS {lastResult.student.nis} · {lastResult.student.className}
                      </div>
                      {lastResult.record && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                              STATUS_STYLES[lastResult.record.status].bgClass
                            } ${STATUS_STYLES[lastResult.record.status].textClass} ${
                              STATUS_STYLES[lastResult.record.status].borderClass
                            }`}
                          >
                            {lastResult.record.status}
                          </span>
                          {lastResult.record.checkInTime && (
                            <span className="font-mono tabular-nums text-slate-700">
                              Datang {lastResult.record.checkInTime}
                            </span>
                          )}
                          {lastResult.record.checkOutTime && (
                            <span className="font-mono tabular-nums text-blue-700 font-semibold">
                              Pulang {lastResult.record.checkOutTime}
                            </span>
                          )}
                          {typeof lastResult.confidenceScore === 'number' && (
                            <span className="font-mono tabular-nums text-slate-500">
                              Skor {lastResult.confidenceScore}%
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {settings && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
                <span>Jadwal Presensi Datang &amp; Pulang (WIB)</span>
              </div>
              <div className="grid grid-cols-2 gap-y-2 text-slate-600">
                <span>Jam Mulai Datang</span>
                <span className="font-mono tabular-nums text-right text-slate-900 font-medium">
                  {settings.startTime} WIB
                </span>
                <span>Batas Tepat Waktu</span>
                <span className="font-mono tabular-nums text-right text-slate-900 font-medium">
                  {settings.onTimeLimit} WIB (+{settings.lateToleranceMinutes} mnt)
                </span>
                <span>Batas Tutup Datang</span>
                <span className="font-mono tabular-nums text-right text-slate-900 font-medium">
                  {settings.closeTime} WIB
                </span>
                <span>Sesi Presensi Pulang</span>
                <span className="font-mono tabular-nums text-right text-blue-700 font-semibold">
                  {settings.checkOutStartTime} – {settings.checkOutEndTime} WIB
                </span>
              </div>
              <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100 leading-relaxed">
                Sesuai UU No. 27 Tahun 2022, siswa yang memiliki kendala atau memilih jalur
                non-biometrik tetap dilayani melalui Presensi Manual oleh petugas piket.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (!standalone) {
    return mainBody;
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Standalone Kiosk Topbar */}
      <header className="bg-[#0B1D3A] text-white border-b border-white/10 px-4 sm:px-8 py-3.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/src/assets/images/school_emblem_logo_1795785674218.jpg"
              alt="Logo SMK As-Syafi'iyah"
              className="w-10 h-10 rounded-lg object-cover bg-white p-0.5 shrink-0"
            />
            <div>
              <div className="font-display font-bold text-base tracking-tight">
                SMART PRESENSI — KIOS MANDIRI
              </div>
              <div className="text-xs text-slate-300">
                {kioskStatus?.schoolName ?? "SMK As-Syafi'iyah"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="text-right">
              <div className="text-xs text-slate-300">{liveClock.dateText}</div>
              <div className="text-base font-bold font-mono tabular-nums flex items-center justify-end gap-1.5">
                <Clock className="w-4 h-4 text-blue-300" />
                <span>{liveClock.timeText} WIB</span>
              </div>
            </div>

            {onExitStandalone && (
              <button
                type="button"
                onClick={onExitStandalone}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-lg border border-white/15 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Masuk Staf / Admin</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6">{mainBody}</main>
    </div>
  );
}
