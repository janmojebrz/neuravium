import assert from 'node:assert/strict';
import test from 'node:test';
import { INTERACTION_FPS, nextFrameDeadline, renderQuality, wheelZoomDistance } from '../src/lib/genome/render-policy.ts';

test('frame pacing targets 60 FPS on both 60 and 120 Hz displays', () => {
  assert.equal(INTERACTION_FPS, 60);
  for (const hz of [60, 120]) {
    let deadline = 0, frames = 0;
    for (let tick = 0; tick < hz * 2; tick++) {
      const time = tick * 1000 / hz;
      if (time < deadline - .75) continue;
      frames++; deadline = nextFrameDeadline(time, deadline);
    }
    assert.ok(frames >= 119 && frames <= 121, `${hz} Hz produced ${frames} frames over two seconds`);
  }
});

test('camera settling always restores the original full resolution and bloom', () => {
  for (const ratio of [1, 1.25, 1.5]) for (const pressure of [0, 1, 2]) {
    assert.deepEqual(renderQuality(3840, 2160, ratio, false, pressure), { ratio, bloomScale: 1 });
  }
});

test('moving quality adapts pixel work without exceeding native quality or removing bloom', () => {
  for (const ratio of [.755, 1, 1.25, 1.5]) {
    const small = renderQuality(1382, 864, ratio, true);
    const large = renderQuality(3840, 2160, ratio, true);
    assert.ok(large.ratio <= small.ratio && small.ratio <= ratio);
    assert.ok(large.ratio >= Math.min(.75, ratio));
    assert.equal(large.bloomScale, .75);
    assert.ok(renderQuality(1382, 864, ratio, true, 2).ratio <= small.ratio);
  }
});

test('resuming after a long idle does not create a catch-up render burst', () => {
  const next = nextFrameDeadline(100_000, 10);
  assert.ok(next > 100_000 && next <= 100_000 + 1000 / 60);
});

test('wheel zoom preserves direction, normalized device modes, bounds and inverse travel', () => {
  const zoom = delta => wheelZoomDistance(500, delta, 0, false, 65, 1800);
  assert.ok(zoom(-50) < 500 && zoom(50) > 500);
  assert.ok(Math.abs(wheelZoomDistance(zoom(-50), 50, 0, false, 65, 1800) - 500) < 1e-9);
  assert.equal(wheelZoomDistance(500, 2, 1, false, 65, 1800), zoom(32));
  assert.equal(wheelZoomDistance(500, 2, 2, false, 65, 1800), zoom(200));
  assert.equal(wheelZoomDistance(500, 2, 0, true, 65, 1800), zoom(20));
  assert.equal(wheelZoomDistance(65, -10000, 0, false, 65, 1800), 65);
  assert.equal(wheelZoomDistance(1800, 10000, 0, false, 65, 1800), 1800);
});
