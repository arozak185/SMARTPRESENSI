import * as faceapi from '@vladmandic/face-api';

let modelsLoaded = false;
let modelsLoadingPromise: Promise<void> | null = null;

export async function ensureFaceModelsLoaded(): Promise<void> {
  if (modelsLoaded) return;
  if (modelsLoadingPromise) return modelsLoadingPromise;

  modelsLoadingPromise = (async () => {
    const modelUrl = '/models';
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
      faceapi.nets.ssdMobilenetv1.loadFromUri(modelUrl),
      faceapi.nets.faceLandmark68Net.loadFromUri(modelUrl),
      faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl),
    ]);
    modelsLoaded = true;
  })();

  return modelsLoadingPromise;
}

export type LivenessChallengeType = 'BERKEDIP' | 'NOLEH_KIRI' | 'NOLEH_KANAN';

export interface FaceAnalysisResult {
  detected: boolean;
  confidence: number;
  box: { x: number; y: number; width: number; height: number } | null;
  landmarks: faceapi.Point[] | null;
  embedding: number[] | null;
  qualityOk: boolean;
  qualityReason: string;
  earAverage: number; // Eye Aspect Ratio for blink detection
  yawRatio: number; // < 0.72 left turn, > 1.38 right turn (mirrored/unmirrored adjusted)
}

function dist(a: faceapi.Point, b: faceapi.Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function computeEyeAspectRatio(eye: faceapi.Point[]): number {
  if (eye.length < 6) return 0.3;
  const v1 = dist(eye[1], eye[5]);
  const v2 = dist(eye[2], eye[4]);
  const h = dist(eye[0], eye[3]);
  if (h === 0) return 0.3;
  return (v1 + v2) / (2.0 * h);
}

export async function analyzeVideoFrame(
  input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  options: { useTinyDetector?: boolean } = {}
): Promise<FaceAnalysisResult> {
  await ensureFaceModelsLoaded();

  const detectorOptions = options.useTinyDetector
    ? new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.55 })
    : new faceapi.SsdMobilenetv1Options({ minConfidence: 0.55 });

  const detection = await faceapi
    .detectSingleFace(input, detectorOptions)
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection) {
    return {
      detected: false,
      confidence: 0,
      box: null,
      landmarks: null,
      embedding: null,
      qualityOk: false,
      qualityReason: 'Wajah tidak terdeteksi di area kamera.',
      earAverage: 0.3,
      yawRatio: 1.0,
    };
  }

  const box = detection.detection.box;
  const score = detection.detection.score;
  const leftEye = detection.landmarks.getLeftEye();
  const rightEye = detection.landmarks.getRightEye();
  const nose = detection.landmarks.getNose();
  const jaw = detection.landmarks.getJawOutline();

  const earLeft = computeEyeAspectRatio(leftEye);
  const earRight = computeEyeAspectRatio(rightEye);
  const earAverage = (earLeft + earRight) / 2;

  // Nose tip (index 3 in nose array) relative to left & right jaw edge
  const noseTip = nose[3] ?? nose[0];
  const leftEdge = jaw[0];
  const rightEdge = jaw[16] ?? jaw[jaw.length - 1];
  const leftDist = dist(noseTip, leftEdge);
  const rightDist = dist(noseTip, rightEdge);
  const yawRatio = rightDist > 1 ? leftDist / rightDist : 1.0;

  let qualityOk = true;
  let qualityReason = 'Kualitas wajah baik';

  if (score < 0.7) {
    qualityOk = false;
    qualityReason = 'Pencahayaan kurang jelas, hadapkan wajah ke kamera.';
  } else if (box.width < 95 || box.height < 95) {
    qualityOk = false;
    qualityReason = 'Posisi wajah terlalu jauh, mohon dekatkan ke kamera.';
  }

  return {
    detected: true,
    confidence: Number(score.toFixed(3)),
    box: {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    },
    landmarks: detection.landmarks.positions,
    embedding: Array.from(detection.descriptor),
    qualityOk,
    qualityReason,
    earAverage: Number(earAverage.toFixed(3)),
    yawRatio: Number(yawRatio.toFixed(3)),
  };
}

export function averageNormalizedEmbeddings(embeddings: number[][]): number[] {
  if (embeddings.length === 0) return [];
  const dim = embeddings[0].length;
  const sum = new Array<number>(dim).fill(0);
  for (const emb of embeddings) {
    for (let i = 0; i < dim; i++) {
      sum[i] += emb[i];
    }
  }
  const avg = sum.map((v) => v / embeddings.length);
  const norm = Math.hypot(...avg) || 1;
  return avg.map((v) => v / norm);
}

export function drawFaceOverlay(
  canvas: HTMLCanvasElement,
  sourceWidth: number,
  sourceHeight: number,
  result: FaceAnalysisResult,
  mirrored = true
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  if (canvas.width !== sourceWidth || canvas.height !== sourceHeight) {
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (!result.detected || !result.box) return;

  const boxX = mirrored
    ? sourceWidth - result.box.x - result.box.width
    : result.box.x;
  const { y, width, height } = result.box;

  ctx.strokeStyle = result.qualityOk ? '#16A34A' : '#D97706';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(boxX, y, width, height);

  // Corner brackets
  const corner = 18;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(boxX, y + corner);
  ctx.lineTo(boxX, y);
  ctx.lineTo(boxX + corner, y);

  ctx.moveTo(boxX + width - corner, y);
  ctx.lineTo(boxX + width, y);
  ctx.lineTo(boxX + width, y + corner);

  ctx.moveTo(boxX, y + height - corner);
  ctx.lineTo(boxX, y + height);
  ctx.lineTo(boxX + corner, y + height);

  ctx.moveTo(boxX + width - corner, y + height);
  ctx.lineTo(boxX + width, y + height);
  ctx.lineTo(boxX + width, y + height - corner);
  ctx.stroke();

  if (result.landmarks) {
    ctx.fillStyle = 'rgba(29, 78, 216, 0.75)';
    for (const pt of result.landmarks) {
      const px = mirrored ? sourceWidth - pt.x : pt.x;
      ctx.beginPath();
      ctx.arc(px, pt.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
