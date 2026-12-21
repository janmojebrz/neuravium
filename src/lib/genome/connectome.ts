// Presentation geometry only. No author, coauthorship, or metadata is generated here.
export type Point3 = readonly [number, number, number];
export const AXON_SEGMENTS = 20;

export function neuralColor(index: number, unclassified = false) {
  if (unclassified) return "#8590ab";
  const family = index % 3;
  const hue = [222, 260, 188][family] + Math.floor(index / 3) * 2.1;
  return `hsl(${hue}, ${family === 1 ? 88 : 90}%, ${65 + index % 4 * 2}%)`;
}

export function identitySeed(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967296;
}

export function neuronRadius(publications: number, connections: number) {
  return 1.6 + Math.min(3.1, Math.log1p(publications) * 0.65 + Math.log1p(connections) * 0.3);
}

// Nearby incident edges leave through shared angular ports, producing branch-like bundles.
// Ports and curve bends are schematic styling, never intermediate people or inferred links.
export function axonControls(a: Point3, b: Point3, sourceSeed: number, targetSeed: number): [Point3, Point3] {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const distance = Math.hypot(dx, dy, dz);
  const reach = Math.min(65, distance * 0.37);
  const port = (angle: number, seed: number) => Math.round((angle - seed * 0.4) / (Math.PI / 3)) * Math.PI / 3 + seed * 0.4;
  const start = port(Math.atan2(dy, dx), sourceSeed);
  const end = port(Math.atan2(-dy, -dx), targetSeed);
  return [
    [a[0] + Math.cos(start) * reach, a[1] + Math.sin(start) * reach, a[2] + dz * 0.24 + Math.sin(sourceSeed * 6.28) * reach * 0.28],
    [b[0] + Math.cos(end) * reach, b[1] + Math.sin(end) * reach, b[2] - dz * 0.24 + Math.sin(targetSeed * 6.28) * reach * 0.28],
  ];
}

export function sampleAxon(a: Point3, b: Point3, sourceSeed: number, targetSeed: number, output = new Float32Array((AXON_SEGMENTS + 1) * 3)) {
  const [c, d] = axonControls(a, b, sourceSeed, targetSeed);
  const trunkA = a.map((v, axis) => v + (c[axis] - v) * 0.45);
  const trunkB = b.map((v, axis) => v + (d[axis] - v) * 0.45);
  for (let i = 0; i <= AXON_SEGMENTS; i++) {
    const progress = i / AXON_SEGMENTS;
    for (let axis = 0; axis < 3; axis++) {
      if (progress < 0.12) output[i * 3 + axis] = a[axis] + (trunkA[axis] - a[axis]) * progress / 0.12;
      else if (progress > 0.88) output[i * 3 + axis] = trunkB[axis] + (b[axis] - trunkB[axis]) * (progress - 0.88) / 0.12;
      else {
        const t = (progress - 0.12) / 0.76, u = 1 - t;
        output[i * 3 + axis] = u * u * u * trunkA[axis] + 3 * u * u * t * c[axis] + 3 * u * t * t * d[axis] + t * t * t * trunkB[axis];
      }
    }
  }
  return output;
}

export function fieldColor(id: string) {
  if (id === "unclassified") return neuralColor(0, true);
  const code = Number(id.split("/").at(-1));
  return neuralColor(Number.isFinite(code) ? code + 1 : Math.floor(identitySeed(id) * 30));
}
