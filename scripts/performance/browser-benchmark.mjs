// Run with an existing Playwright browser. No production instrumentation or paid service.
// Import this function in browser_run_code_unsafe; see docs/PERFORMANCE.md.
export default async function benchmark(page, { url, nodes = 240, rounds = 2 } = {}) {
  const context = await page.context().browser().newContext({
    viewport: { width: 1440, height: 960 }, deviceScaleFactor: 2,
  });
  await context.addInitScript(() => {
    const probe = window.__vgProbe = {
      frames: [], phase: 'warmup', gpu: null, gpuTimer: false,
      workers: 0, messages: 0, uploads: 0, allocations: 0, callbacks: 0,
    };
    let current = null, gl = null, extension = null, sequence = 0;
    const queries = [];
    for (const prototype of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
      for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        const original = prototype[name];
        if (!original) continue;
        prototype[name] = function (...args) {
          if (current) {
            if (!gl || gl !== this) {
              if (gl) { for (const pending of queries) gl.deleteQuery(pending.query); queries.length = 0; }
              // The instrumentation follows each actual drawing context.
              // eslint-disable-next-line @typescript-eslint/no-this-alias
              gl = this;
              const debug = gl.getExtension('WEBGL_debug_renderer_info');
              probe.gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
              extension = gl.getExtension('EXT_disjoint_timer_query_webgl2');
              probe.gpuTimer = !!extension;
            }
            if (!current.calls && extension && sequence++ % 4 === 0 && !gl.getQuery(extension.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) {
              current.query = gl.createQuery();
              gl.beginQuery(extension.TIME_ELAPSED_EXT, current.query);
            }
            current.calls++;
          }
          return original.apply(this, args);
        };
      }
      for (const name of ['bufferData', 'bufferSubData', 'createBuffer', 'createTexture', 'createProgram']) {
        const original = prototype[name];
        prototype[name] = function (...args) {
          if (name.startsWith('buffer')) probe.uploads++;
          else probe.allocations++;
          return original.apply(this, args);
        };
      }
    }
    const raf = requestAnimationFrame;
    window.requestAnimationFrame = callback => raf(time => {
      probe.callbacks++;
      const previous = current;
      const frame = { t: time, phase: probe.phase, calls: 0, uploads: probe.uploads, allocations: probe.allocations };
      const start = performance.now();
      current = frame;
      try { callback(time); }
      finally {
        current = previous;
        if (frame.query) { gl.endQuery(extension.TIME_ELAPSED_EXT); queries.push(frame); }
        if (frame.calls) {
          frame.cpu = performance.now() - start;
          frame.uploads = probe.uploads - frame.uploads;
          frame.allocations = probe.allocations - frame.allocations;
          probe.frames.push(frame);
        }
        for (let i = queries.length - 1; i >= 0; i--) {
          const pending = queries[i];
          if (gl.getQueryParameter(pending.query, gl.QUERY_RESULT_AVAILABLE)) {
            if (!gl.getParameter(extension.GPU_DISJOINT_EXT)) pending.gpu = gl.getQueryParameter(pending.query, gl.QUERY_RESULT) / 1e6;
            gl.deleteQuery(pending.query); delete pending.query; queries.splice(i, 1);
          }
        }
      }
    });
    const NativeWorker = Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args); probe.workers++;
        this.addEventListener('message', () => probe.messages++);
      }
    };
  });
  const p = await context.newPage();
  try {
    await p.goto(url);
    await p.locator('canvas').waitFor();
    // Keep the render viewport identical across interface-layout changes.
    await p.addStyleTag({ content: '.network-layer{inset:64px 0 32px 58px!important}' });
    if (nodes !== 240) {
      await p.getByRole('button', { name: 'Toggle exploration filters' }).click();
      await p.getByLabel('Researchers in view', { exact: true }).fill(String(nodes));
      await p.keyboard.press('Escape');
    }
    await p.waitForTimeout(5000);
    await p.getByRole('button', { name: 'Fit network', exact: true }).click();
    await p.waitForTimeout(2500);
    for (let round = 0; round < rounds; round++) {
      await p.evaluate(r => { window.__vgProbe.phase = `rotate-${r}`; }, round);
      await p.mouse.move(730, 450); await p.mouse.down();
      for (let i = 0; i < 160; i++) {
        await p.mouse.move(730 + 170 * Math.sin(i / 25), 450 + 70 * Math.cos(i / 20));
        await p.waitForTimeout(8);
      }
      await p.mouse.up();
      await p.evaluate(r => { window.__vgProbe.phase = `zoom-${r}`; }, round);
      for (let i = 0; i < 35; i++) {
        await p.mouse.wheel(0, i < 18 ? -20 : 20); await p.waitForTimeout(18);
      }
      await p.evaluate(() => { window.__vgProbe.phase = 'settling'; });
      await p.waitForTimeout(3000);
      await p.evaluate(r => { window.__vgProbe.phase = `idle-${r}`; window.__vgProbe.idleStart = window.__vgProbe.callbacks; }, round);
      await p.waitForTimeout(1000);
      await p.evaluate(r => {
        window.__vgProbe[`idleCallbacks-${r}`] = window.__vgProbe.callbacks - window.__vgProbe.idleStart;
      }, round);
    }
    return await p.evaluate(({ nodes, rounds }) => {
      const probe = window.__vgProbe;
      const quantile = (values, fraction) => values.slice().sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)] ?? null;
      const phases = {};
      for (let round = 0; round < rounds; round++) for (const action of ['rotate', 'zoom', 'idle']) {
        const name = `${action}-${round}`, frames = probe.frames.filter(f => f.phase === name);
        const gaps = frames.slice(1).map((f, i) => f.t - frames[i].t);
        phases[name] = {
          frames: frames.length,
          fps: gaps.length ? 1000 * gaps.length / gaps.reduce((sum, n) => sum + n, 0) : 0,
          frameP50ms: quantile(gaps, .5), frameP95ms: quantile(gaps, .95),
          cpuP50ms: quantile(frames.map(f => f.cpu), .5), cpuP95ms: quantile(frames.map(f => f.cpu), .95),
          gpuP50ms: quantile(frames.flatMap(f => f.gpu === undefined ? [] : [f.gpu]), .5),
          drawCallsP50: quantile(frames.map(f => f.calls), .5),
          uploads: frames.reduce((sum, f) => sum + f.uploads, 0),
          allocations: frames.reduce((sum, f) => sum + f.allocations, 0),
          ...(action === 'idle' ? { rafCallbacks: probe[`idleCallbacks-${round}`] } : {}),
        };
      }
      const canvas = document.querySelector('canvas');
      return {
        nodes, rounds, phases, gpu: probe.gpu, gpuTimer: probe.gpuTimer,
        drawing: [canvas.width, canvas.height], css: [canvas.clientWidth, canvas.clientHeight],
        workers: probe.workers, messages: probe.messages, browser: navigator.userAgent,
      };
    }, { nodes, rounds });
  } finally { await context.close(); }
}
