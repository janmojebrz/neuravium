// Deterministic 3D spring/repulsion simulation, bounded and entirely off the UI thread.
import type { Edge, Researcher } from "./types";

const scope = self as unknown as { onmessage: ((event: MessageEvent) => void) | null; postMessage: (message: unknown, transfer: Transferable[]) => void };
let generation = 0;
scope.onmessage = ({ data }: MessageEvent<{ nodes: Researcher[]; links: Edge[]; groups: string[] }>) => {
  const current = ++generation;
  const { nodes, links, groups } = data;
  const n = nodes.length;
  const positions = new Float32Array(n * 3);
  const velocity = new Float32Array(n * 3);
  const anchors = new Float32Array(n * 3);
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const edges = links.map(e => [index.get(e.source)!, index.get(e.target)!, Math.min(e.weight, 5)]);
  let seed = 19;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  for (let i = 0; i < n; i++) {
    const g = Math.max(0, groups.indexOf(nodes[i].group));
    const angle = g * 2.399963;
    const radius = groups.length > 1 ? 100 + Math.sqrt(g) * 28 : 0;
    const center = [Math.cos(angle) * radius, Math.sin(angle) * radius * 0.7, Math.sin(g * 1.7) * 85];
    for (let axis = 0; axis < 3; axis++) {
      anchors[i * 3 + axis] = center[axis];
      positions[i * 3 + axis] = center[axis] + (random() - 0.5) * 180;
    }
  }
  let tick = 0;
  function batch() {
    if (generation !== current) return;
    for (let step = 0; step < 3 && tick < 150; step++, tick++) {
      const alpha = Math.max(0.06, 1 - tick / 160);
      // At higher node limits sample rotating repulsion partners, keeping work O(n*240).
      const stride = Math.max(1, Math.ceil(n / 240));
      for (let i = 0; i < n; i++) {
        const a = i * 3;
        for (let j = tick % stride; j < n; j += stride) {
          if (i === j) continue;
          const b = j * 3;
          const dx = positions[a] - positions[b], dy = positions[a + 1] - positions[b + 1], dz = positions[a + 2] - positions[b + 2];
          const d2 = dx * dx + dy * dy + dz * dz + 45;
          const force = Math.min(0.12, 110 * stride / (d2 * Math.sqrt(d2))) * alpha;
          velocity[a] += dx * force; velocity[a + 1] += dy * force; velocity[a + 2] += dz * force;
        }
        for (let axis = 0; axis < 3; axis++) {
          velocity[a + axis] += (anchors[a + axis] - positions[a + axis]) * 0.0018 * alpha;
        }
      }
      for (const [i, j, weight] of edges) {
        const a = i * 3, b = j * 3;
        const dx = positions[b] - positions[a], dy = positions[b + 1] - positions[a + 1], dz = positions[b + 2] - positions[a + 2];
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const force = (distance - 34) / distance * 0.006 * Math.sqrt(weight) * alpha;
        velocity[a] += dx * force; velocity[a + 1] += dy * force; velocity[a + 2] += dz * force;
        velocity[b] -= dx * force; velocity[b + 1] -= dy * force; velocity[b + 2] -= dz * force;
      }
      for (let i = 0; i < positions.length; i++) {
        velocity[i] *= 0.72;
        positions[i] += Math.max(-6, Math.min(6, velocity[i]));
      }
    }
    const copy = positions.slice();
    scope.postMessage({ positions: copy, progress: tick / 150 }, [copy.buffer]);
    if (tick < 150) setTimeout(batch, 16);
  }
  batch();
};
