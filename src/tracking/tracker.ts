import { FaceLandmarker, FilesetResolver, HandLandmarker, type FaceLandmarkerResult, type HandLandmarkerResult } from '@mediapipe/tasks-vision';

export interface TrackFrame {
  faceLandmarks: { x: number; y: number; z?: number }[] | null;
  matrix: number[] | null;
  hands: { landmarks: { x: number; y: number }[]; handedness: 'Left' | 'Right' | 'Unknown' }[];
  fps: number;
}

export class Tracker {
  /** Skip face detection (cart page: only the hand is needed, so it runs about twice as fast). */
  handsOnly = false;
  private face: FaceLandmarker | null = null;
  private hands: HandLandmarker | null = null;
  private running = false;
  private raf = 0;
  private lastTs = -1;
  private fpsStamp = 0;
  private fpsFrames = 0;
  fps = 0;

  async init(wasmBase: string, faceModel: string, handModel: string, minFaceConfidence: number): Promise<void> {
    const fileset = await FilesetResolver.forVisionTasks(wasmBase);
    this.face = await createFace(fileset, faceModel, minFaceConfidence);
    this.hands = await createHands(fileset, handModel);
  }

  private generation = 0;

  start(video: HTMLVideoElement, onFrame: (frame: TrackFrame) => void): void {
    this.stop();
    this.running = true;
    // Run the models once per new camera frame. The screen redraws about 60 times a second but a webcam
    // gives about 30 frames, so without this every camera frame was analysed twice.
    type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    const frameVideo = video as FrameVideo;
    const perFrame = typeof frameVideo.requestVideoFrameCallback === 'function';
    let fresh = !perFrame;
    const generation = ++this.generation;
    if (perFrame) {
      const onVideoFrame = () => {
        if (!this.running || generation !== this.generation) return;
        fresh = true;
        frameVideo.requestVideoFrameCallback?.(onVideoFrame);
      };
      frameVideo.requestVideoFrameCallback?.(onVideoFrame);
    }
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (!this.face || !this.hands || video.readyState < 2 || !video.videoWidth) return;
      if (!fresh) return;
      if (perFrame) fresh = false;
      let ts = Math.round(performance.now());
      if (ts <= this.lastTs) ts = this.lastTs + 1;
      this.lastTs = ts;
      let face: FaceLandmarkerResult | null = null;
      let hands: HandLandmarkerResult | null = null;
      try {
        face = this.handsOnly ? ({ faceLandmarks: [], faceBlendshapes: [], facialTransformationMatrixes: [] } as unknown as FaceLandmarkerResult) : this.face.detectForVideo(video, ts);
      } catch {
        face = null;
      }
      try {
        hands = this.hands.detectForVideo(video, ts);
      } catch {
        hands = null;
      }
      if (!face) return;
      this.fpsFrames += 1;
      const now = performance.now();
      if (now - this.fpsStamp >= 500) {
        this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsStamp));
        this.fpsFrames = 0;
        this.fpsStamp = now;
      }
      const faces = face.faceLandmarks ?? [];
      const picked = faces.length ? chooseFace(faces) : -1;
      const landmarks = picked >= 0 ? faces[picked] : null;
      const matrix = picked >= 0 ? face.facialTransformationMatrixes?.[picked]?.data ?? null : null;
      onFrame({
        faceLandmarks: landmarks,
        matrix,
        hands: (hands?.landmarks ?? []).map((points, index) => ({
          landmarks: points,
          handedness: hands ? handednessOf(hands, index) : 'Unknown',
        })),
        fps: this.fps,
      });
    };
    this.fpsStamp = performance.now();
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  close(): void {
    this.stop();
    this.face?.close();
    this.hands?.close();
    this.face = null;
    this.hands = null;
  }
}

/** Prefer the larger face, and a face nearer the middle when sizes are close. */
export function facePresenceScore(landmarks: { x: number; y: number }[]): number {
  if (!landmarks.length) return 0;
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const point of landmarks) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const area = Math.max(0, maxX - minX) * Math.max(0, maxY - minY);
  const dist = Math.hypot((minX + maxX) / 2 - 0.5, (minY + maxY) / 2 - 0.5);
  return area / (0.25 + dist);
}

export function chooseFace(faces: { x: number; y: number }[][]): number {
  let best = 0;
  let bestScore = -1;
  faces.forEach((landmarks, index) => {
    const score = facePresenceScore(landmarks);
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  });
  return best;
}

function handednessOf(result: HandLandmarkerResult, index: number): 'Left' | 'Right' | 'Unknown' {
  const bag = result.handedness?.[index] ?? result.handednesses?.[index];
  const name = bag?.[0]?.categoryName ?? '';
  if (name === 'Left' || name === 'Right') return name;
  return 'Unknown';
}

async function createFace(
  fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
  model: string,
  minFaceConfidence: number,
): Promise<FaceLandmarker> {
  const options = {
    runningMode: 'VIDEO' as const,
    numFaces: 1,
    minFaceDetectionConfidence: minFaceConfidence,
    minFacePresenceConfidence: minFaceConfidence,
    minTrackingConfidence: minFaceConfidence,
    outputFacialTransformationMatrixes: true,
    outputFaceBlendshapes: false,
  };
  try {
    return await FaceLandmarker.createFromOptions(fileset, {
      ...options,
      canvas: document.createElement('canvas'),
      baseOptions: { modelAssetPath: model, delegate: 'GPU' },
    });
  } catch {
    return FaceLandmarker.createFromOptions(fileset, {
      ...options,
      baseOptions: { modelAssetPath: model, delegate: 'CPU' },
    });
  }
}

async function createHands(
  fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
  model: string,
): Promise<HandLandmarker> {
  const options = {
    runningMode: 'VIDEO' as const,
    numHands: 2,
    minHandDetectionConfidence: 0.7,
    minHandPresenceConfidence: 0.7,
    minTrackingConfidence: 0.5,
  };
  try {
    return await HandLandmarker.createFromOptions(fileset, {
      ...options,
      canvas: document.createElement('canvas'),
      baseOptions: { modelAssetPath: model, delegate: 'GPU' },
    });
  } catch {
    return HandLandmarker.createFromOptions(fileset, {
      ...options,
      baseOptions: { modelAssetPath: model, delegate: 'CPU' },
    });
  }
}
