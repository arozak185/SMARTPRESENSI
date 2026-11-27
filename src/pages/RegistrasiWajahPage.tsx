import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  FlaskConical,
  ScanFace,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useMasterData } from '../hooks/useMasterData';
import { useToast } from '../hooks/useToast';
import { apiClient } from '../services/apiClient';
import {
  analyzeVideoFrame,
  averageNormalizedEmbeddings,
  drawFaceOverlay,
  ensureFaceModelsLoaded,
} from '../services/faceRecognitionService';
import type { FaceTemplateSummary, Student } from '../types/index';

interface CapturedSample {
  label: string;
  embedding: number[];
  confidence: number;
  thumbnailUrl: string;
}

const SAMPLE_ANGLES = ['Hadap Depan', 'Sedikit Serong Kiri', 'Sedikit Serong Kanan'];

export function RegistrasiWajahPage() {
  const { master } = useMasterData();
  const { showToast } = useToast();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [students, setStudents] = useState<Student[]>([]);
  const [templates, setTemplates] = useState<FaceTemplateSummary[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [facePreviewOk, setFacePreviewOk] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [samples, setSamples] = useState<CapturedSample[]>([]);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Accuracy testing state
  const [testThreshold, setTestThreshold] = useState(0.48);
  const [testingMatch, setTestingMatch] = useState(false);
  const [testResult, setTestResult] = useState<{
    matched: boolean;
    distance: number;
    confidenceScore: number;
    thresholdUsed: number;
    student: { id: string; nis: string; fullName: string; className: string } | null;
  } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [stuList, tplList] = await Promise.all([
        apiClient.getStudents(),
        apiClient.getFaceTemplates(),
      ]);
      setStudents(stuList);
      setTemplates(tplList);
      if (!selectedStudentId && stuList.length > 0) {
        setSelectedStudentId(stuList[0].id);
      }
    } catch (err) {
      showToast(
        'Gagal Memuat Data',
        err instanceof Error ? err.message : 'Terjadi kesalahan',
        'error'
      );
    }
  }, [selectedStudentId, showToast]);

  useEffect(() => {
    void loadData();
    if (master?.attendanceSettings.faceMatchThreshold) {
      setTestThreshold(master.attendanceSettings.faceMatchThreshold);
    }
  }, [loadData, master]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setFacePreviewOk(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setCameraLoading(true);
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
        // Fallback to any available webcam if strict facingMode/resolution fails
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
    } catch (err) {
      stopCamera();
      setCameraError(
        err instanceof Error
          ? `Kamera tidak tersedia (${err.message}). Anda tetap dapat mengunggah foto wajah siswa.`
          : 'Kamera tidak tersedia.'
      );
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
  }, [cameraActive, selectedStudentId]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Live face alignment preview overlay while camera is active
  useEffect(() => {
    if (!cameraActive || !modelsReady) return;
    let cancelled = false;
    let timerId: number;

    const tickPreview = async () => {
      if (cancelled || !videoRef.current || !canvasRef.current) return;
      const video = videoRef.current;
      if (video.readyState >= 2 && video.videoWidth > 0) {
        try {
          const analysis = await analyzeVideoFrame(video, { useTinyDetector: true });
          if (!cancelled && canvasRef.current) {
            drawFaceOverlay(
              canvasRef.current,
              video.videoWidth,
              video.videoHeight,
              analysis,
              true
            );
            setFacePreviewOk(analysis.detected && analysis.qualityOk);
          }
        } catch {
          // Ignore transient preview frame errors
        }
      }
      if (!cancelled) {
        timerId = window.setTimeout(() => void tickPreview(), 280);
      }
    };

    void tickPreview();
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [cameraActive, modelsReady]);

  const selectedStudent = students.find((s) => s.id === selectedStudentId) ?? null;
  const selectedTemplate = templates.find((t) => t.studentId === selectedStudentId) ?? null;

  const handleCaptureSample = async () => {
    if (!videoRef.current) return;
    setCapturing(true);
    try {
      const analysis = await analyzeVideoFrame(videoRef.current, { useTinyDetector: false });
      if (canvasRef.current && videoRef.current) {
        drawFaceOverlay(
          canvasRef.current,
          videoRef.current.videoWidth || 640,
          videoRef.current.videoHeight || 480,
          analysis,
          true
        );
      }
      if (!analysis.detected || !analysis.embedding) {
        showToast('Wajah Tidak Terdeteksi', 'Pastikan wajah berada di dalam area kamera.', 'error');
        return;
      }
      if (!analysis.qualityOk) {
        showToast('Kualitas Belum Memenuhi', analysis.qualityReason, 'error');
        return;
      }
      // Snapshot small thumbnail only for profile card display
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = 200;
      snapCanvas.height = 200;
      const ctx = snapCanvas.getContext('2d');
      if (ctx) {
        const v = videoRef.current;
        const size = Math.min(v.videoWidth, v.videoHeight);
        const sx = (v.videoWidth - size) / 2;
        const sy = (v.videoHeight - size) / 2;
        ctx.drawImage(v, sx, sy, size, size, 0, 0, 200, 200);
      }

      const angleLabel = SAMPLE_ANGLES[samples.length] ?? `Sampel ${samples.length + 1}`;
      setSamples((prev) => [
        ...prev,
        {
          label: angleLabel,
          embedding: analysis.embedding!,
          confidence: analysis.confidence,
          thumbnailUrl: snapCanvas.toDataURL('image/jpeg', 0.8),
        },
      ]);
      showToast('Sampel Wajah Diambil', `${angleLabel} · Skor kualitas ${(analysis.confidence * 100).toFixed(0)}%`, 'success');
    } catch (err) {
      showToast('Gagal Ekstraksi', err instanceof Error ? err.message : 'Kesalahan CV', 'error');
    } finally {
      setCapturing(false);
    }
  };

  const handleUploadPhotoSample = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCapturing(true);
    try {
      await ensureFaceModelsLoaded();
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Gambar gagal dibaca'));
        img.src = objectUrl;
      });
      const analysis = await analyzeVideoFrame(img, { useTinyDetector: false });
      URL.revokeObjectURL(objectUrl);

      if (!analysis.detected || !analysis.embedding) {
        showToast('Wajah Tidak Ditemukan', 'Pilih foto dengan wajah menghadap jelas ke depan.', 'error');
        return;
      }

      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = 200;
      snapCanvas.height = 200;
      const ctx = snapCanvas.getContext('2d');
      if (ctx) {
        const size = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 200, 200);
      }

      const angleLabel = SAMPLE_ANGLES[samples.length] ?? `Foto Unggahan ${samples.length + 1}`;
      setSamples((prev) => [
        ...prev,
        {
          label: angleLabel,
          embedding: analysis.embedding!,
          confidence: analysis.confidence,
          thumbnailUrl: snapCanvas.toDataURL('image/jpeg', 0.8),
        },
      ]);
      showToast('Sampel Foto Diproses', `Skor deteksi ${(analysis.confidence * 100).toFixed(0)}%`, 'success');
    } catch (err) {
      showToast('Gagal Memproses Foto', err instanceof Error ? err.message : 'Kesalahan gambar', 'error');
    } finally {
      setCapturing(false);
      e.target.value = '';
    }
  };

  const handleSaveTemplate = async () => {
    if (!selectedStudent) return;
    if (samples.length === 0) {
      showToast('Belum Ada Sampel', 'Ambil minimal 1 sampel wajah (disarankan 3 sudut).', 'error');
      return;
    }
    setSaving(true);
    try {
      const mergedEmbedding = averageNormalizedEmbeddings(samples.map((s) => s.embedding));
      const avgQuality =
        samples.reduce((acc, s) => acc + s.confidence, 0) / samples.length;

      await apiClient.registerFaceTemplate({
        studentId: selectedStudent.id,
        embedding: mergedEmbedding,
        sampleCount: samples.length,
        qualityAverage: Number(avgQuality.toFixed(3)),
        previewPhotoDataUrl: samples[0].thumbnailUrl,
      });
      showToast(
        'Templat Biometrik Disimpan',
        `Wajah ${selectedStudent.fullName} berhasil dienkripsi dan disimpan.`,
        'success'
      );
      setSamples([]);
      await loadData();
    } catch (err) {
      showToast('Gagal Menyimpan Templat', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTemplate = async () => {
    if (!selectedStudent) return;
    setSaving(true);
    try {
      await apiClient.deleteFaceTemplate(selectedStudent.id);
      showToast('Templat Dihapus', `Data biometrik ${selectedStudent.fullName} telah dihapus.`, 'info');
      setConfirmDeleteOpen(false);
      await loadData();
    } catch (err) {
      showToast('Gagal Menghapus', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestAccuracy = async () => {
    setTestingMatch(true);
    try {
      let probe: number[] | null = null;
      if (cameraActive && videoRef.current) {
        const analysis = await analyzeVideoFrame(videoRef.current, { useTinyDetector: false });
        if (analysis.detected && analysis.embedding) {
          probe = analysis.embedding;
        }
      } else if (samples.length > 0) {
        probe = samples[0].embedding;
      }

      if (!probe) {
        showToast(
          'Sumber Uji Tidak Tersedia',
          'Aktifkan kamera atau unggah 1 sampel foto terlebih dahulu untuk uji akurasi.',
          'error'
        );
        return;
      }

      const res = await apiClient.testFaceMatch(probe, testThreshold);
      setTestResult(res);
    } catch (err) {
      showToast('Uji Akurasi Gagal', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setTestingMatch(false);
    }
  };

  const classMap = new Map(master?.classes.map((c) => [c.id, c.name]) ?? []);
  const filteredStudents = students.filter(
    (s) =>
      s.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.nis.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Registrasi Wajah &amp; Uji Akurasi Biometrik</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Ekstraksi embedding 128-dimensi terenkripsi AES-256-GCM dengan verifikasi persetujuan
          orang tua/wali (UU No. 27 Tahun 2022)
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Student Selector */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="text-sm font-semibold text-slate-900">1. Pilih Siswa</div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama atau NIS..."
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          />

          <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {filteredStudents.map((s) => {
              const active = s.id === selectedStudentId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setSelectedStudentId(s.id);
                    setSamples([]);
                  }}
                  className={`w-full text-left py-2.5 px-3 rounded-lg flex items-center justify-between gap-2 text-xs transition-colors ${
                    active ? 'bg-blue-50 border border-blue-200' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{s.fullName}</div>
                    <div className="font-mono tabular-nums text-slate-500">
                      {s.nis} · {classMap.get(s.classId) ?? '-'}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-medium shrink-0 ${
                      s.faceRegistered
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {s.faceRegistered ? 'Terdaftar' : 'Belum'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Capture & Accuracy */}
        <div className="lg:col-span-8 space-y-6">
          {selectedStudent && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{selectedStudent.fullName}</h3>
                  <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                    NIS {selectedStudent.nis} · {classMap.get(selectedStudent.classId) ?? '-'} ·
                    Persetujuan Wali:{' '}
                    <strong className={selectedStudent.parentConsent ? 'text-emerald-700' : 'text-red-700'}>
                      {selectedStudent.parentConsent ? 'Disetujui' : 'Belum Ada'}
                    </strong>
                  </div>
                </div>
                {selectedTemplate && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-200 bg-red-50 text-red-700 text-xs font-semibold rounded-lg hover:bg-red-100"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Templat</span>
                  </button>
                )}
              </div>

              {!selectedStudent.parentConsent || selectedStudent.biometricOptOut ? (
                <div className="p-4 rounded-lg border border-amber-200 bg-amber-50 flex items-start gap-3 text-xs text-amber-800">
                  <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Registrasi Biometrik Dibatasi (UU PDP 27/2022)</div>
                    <p className="mt-0.5">
                      {selectedStudent.biometricOptOut
                        ? 'Siswa menggunakan jalur alternatif non-biometrik (opt-out).'
                        : 'Aktifkan persetujuan orang tua/wali pada menu Data Siswa sebelum merekam biometrik wajah anak.'}
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <div className="space-y-3">
                      <div className="relative aspect-[4/3] bg-slate-950 rounded-lg overflow-hidden flex items-center justify-center">
                        <video
                          ref={videoRef}
                          autoPlay
                          muted
                          playsInline
                          className={`w-full h-full object-cover -scale-x-100 ${
                            cameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
                          }`}
                        />
                        <canvas
                          ref={canvasRef}
                          className={`absolute inset-0 w-full h-full pointer-events-none ${
                            cameraActive ? 'opacity-100' : 'opacity-0'
                          }`}
                        />
                        {cameraActive && (
                          <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded bg-slate-950/75 text-white text-[11px] font-medium">
                            {!modelsReady
                              ? 'Memuat model deteksi wajah...'
                              : facePreviewOk
                                ? 'Wajah siap diambil'
                                : 'Posisikan wajah menghadap kamera'}
                          </div>
                        )}
                        {!cameraActive && (
                          <div className="absolute inset-0 p-4 flex flex-col items-center justify-center text-center text-xs text-slate-300 space-y-2">
                            <ScanFace className="w-8 h-8 text-slate-400" />
                            <p>
                              {cameraLoading
                                ? 'Menghubungkan kamera & memuat model deteksi...'
                                : (cameraError ?? 'Klik "Aktifkan Kamera" atau unggah foto siswa')}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {cameraActive ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleCaptureSample()}
                              disabled={capturing || !modelsReady || samples.length >= 5}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold rounded-lg disabled:bg-blue-400"
                            >
                              <Camera className="w-4 h-4" />
                              <span>
                                {capturing
                                  ? 'Mengekstrak...'
                                  : !modelsReady
                                    ? 'Menyiapkan Model...'
                                    : `Ambil Sampel (${SAMPLE_ANGLES[samples.length] ?? 'Tambahan'})`}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={stopCamera}
                              className="px-3 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg"
                              aria-label="Matikan kamera"
                            >
                              <CameraOff className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void startCamera()}
                            disabled={cameraLoading}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#1D4ED8] disabled:bg-blue-400 text-white text-xs font-semibold rounded-lg"
                          >
                            <Camera className="w-4 h-4" />
                            <span>{cameraLoading ? 'Menghubungkan...' : 'Aktifkan Kamera'}</span>
                          </button>
                        )}

                        <label className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>Unggah Foto</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => void handleUploadPhotoSample(e)}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="text-xs font-semibold text-slate-900">
                        Sampel Biometrik Terkumpul ({samples.length}/3 disarankan)
                      </div>

                      {samples.length === 0 ? (
                        <div className="p-6 border border-dashed border-slate-200 rounded-lg text-center text-xs text-slate-500">
                          Ambil 3 sampel wajah (hadap depan, serong kiri, serong kanan) atau unggah
                          foto siswa untuk membangun templat 128-D terenkripsi.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {samples.map((smp, idx) => (
                            <div
                              key={idx}
                              className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-lg bg-slate-50"
                            >
                              <img
                                src={smp.thumbnailUrl}
                                alt={smp.label}
                                className="w-11 h-11 rounded object-cover border border-slate-200"
                              />
                              <div className="flex-1 min-w-0 text-xs">
                                <div className="font-semibold text-slate-900">{smp.label}</div>
                                <div className="font-mono tabular-nums text-slate-500">
                                  Kualitas {(smp.confidence * 100).toFixed(1)}% · 128-D vektor
                                </div>
                              </div>
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveTemplate()}
                          disabled={saving || samples.length === 0}
                          className="flex-1 py-2.5 px-4 bg-[#0B1D3A] hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg"
                        >
                          {saving
                            ? 'Mengenkripsi & Menyimpan...'
                            : selectedTemplate
                              ? 'Perbarui Templat Wajah'
                              : 'Simpan Templat Biometrik'}
                        </button>
                        {samples.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSamples([])}
                            className="px-3 py-2 border border-slate-300 text-xs font-medium text-slate-700 rounded-lg"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Accuracy Calibration & Testing */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[#1D4ED8]" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Pengujian Akurasi &amp; Kalibrasi Ambang Batas
                </h3>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {templates.length} templat tersimpan
              </span>
            </div>

            <div className="flex flex-wrap items-end gap-4">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ambang Batas Jarak Euclidean: <strong className="font-mono">{testThreshold}</strong>
                </label>
                <input
                  type="range"
                  min={0.35}
                  max={0.65}
                  step={0.01}
                  value={testThreshold}
                  onChange={(e) => setTestThreshold(parseFloat(e.target.value))}
                  className="w-full"
                />
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>0.35 (Sangat Ketat)</span>
                  <span>0.48 (Direkomendasikan)</span>
                  <span>0.65 (Longgar)</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleTestAccuracy()}
                disabled={testingMatch}
                className="px-4 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold rounded-lg whitespace-nowrap"
              >
                {testingMatch ? 'Menguji...' : 'Uji Pencocokan Sekarang'}
              </button>
            </div>

            {testResult && (
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 text-xs flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900">
                    {testResult.matched && testResult.student
                      ? `Cocok dengan: ${testResult.student.fullName} (${testResult.student.className})`
                      : 'Tidak ada templat di bawah ambang batas'}
                  </div>
                  <div className="text-slate-600 font-mono tabular-nums mt-0.5">
                    Jarak Euclidean: {testResult.distance} · Ambang: {testResult.thresholdUsed} · Skor:{' '}
                    {testResult.confidenceScore}%
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded border font-semibold ${
                    testResult.matched
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-red-50 text-red-700 border-red-200'
                  }`}
                >
                  {testResult.matched ? 'VERIFIED' : 'NO MATCH'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDeleteTemplate}
        title="Hapus Templat Biometrik?"
        message={`Data templat wajah terenkripsi milik ${selectedStudent?.fullName ?? 'siswa'} akan dihapus permanen. Siswa tidak dapat melakukan presensi wajah hingga didaftarkan ulang.`}
        confirmLabel="Hapus Templat"
        loading={saving}
      />
    </div>
  );
}
