// Presentation budgets only: never change author/edge selection or neural geometry.
export const INTERACTION_FPS = 60;
export const CAMERA_SETTLE_MS = 180;

export function renderQuality(width: number, height: number, fullRatio: number, moving: boolean, pressure = 0) {
  if (!moving) return { ratio: fullRatio, bloomScale: 1 };
  // Bound moving offscreen pixels on large/Retina screens, retaining every mark.
  const budgetRatio = Math.sqrt(2_400_000 / Math.max(1, width * height));
  const ratio = Math.min(fullRatio, Math.max(Math.min(fullRatio, 0.75), Math.min(fullRatio, budgetRatio) * 0.85 ** pressure));
  return { ratio: Math.min(fullRatio, Math.round(ratio * 100) / 100), bloomScale: 0.75 };
}

export function nextFrameDeadline(time: number, previous: number) {
  const interval = 1000 / INTERACTION_FPS;
  // Accumulate deadlines instead of rounding each frame to a refresh interval.
  return Math.max(previous + interval, time + interval * 0.5);
}

export function wheelZoomDistance(distance: number, delta: number, mode: number, pinch: boolean, min: number, max: number) {
  // Match OrbitControls' line/page/pinch normalization and distance sensitivity.
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? 100 : 1) * (pinch ? 10 : 1);
  const exponent = Math.max(-2, Math.min(2, -Math.log(0.95) * pixels * 0.01));
  return Math.max(min, Math.min(max, distance * Math.exp(exponent)));
}
