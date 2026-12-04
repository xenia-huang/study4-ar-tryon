import { FaceLandmarker, FilesetResolver, HandLandmarker, type FaceLandmarkerResult, type HandLandmarkerResult } from '@mediapipe/tasks-vision';

export interface TrackFrame {
  faceLandmarks: { x: number; y: number; z?: number }[] | null;
  matrix: number[] | null;
  hands: { landmarks: { x: number; y: number }[]; handedness: 'Left' | 'Right' | 'Unknown' }[];
  fps: number;
}

export class Tracker {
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

  start(video: HTMLVideoElement, onFrame: (frame: TrackFrame) => void): void {
    this.stop();
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (!this.face || !this.hands || video.readyState < 2 || !video.videoWidth) return;
      let ts = Math.round(performance.now());
      if (ts <= this.lastTs) ts = this.lastTs + 1;
      this.lastTs = ts;
      let face: FaceLandmarkerResult;
      let hands: HandLandmarkerResult;
      try {
        face = this.face.detectForVideo(video, ts);
        hands = this.hands.detectForVideo(video, ts);
      } catch {
        return;
      }
      this.fpsFrames += 1;
      const now = performance.now();
      if (now - this.fpsStamp >= 500) {
        this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsStamp));
        this.fpsFrames = 0;
        this.fpsStamp = now;
      }
      const landmarks = face.faceLandmarks[0] ?? null;
      const matrix = face.facialTransformationMatrixes?.[0]?.data ?? null;
      onFrame({
        faceLandmarks: landmarks,
        matrix,
        hands: hands.landmarks.map((points, index) => ({
          landmarks: points,
          handedness: handednessOf(hands, index),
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
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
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
