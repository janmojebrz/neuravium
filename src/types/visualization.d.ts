declare module "d3-contour" {
  export type Contour = { type: "MultiPolygon"; value: number; coordinates: number[][][][] };
  type Contours = { (values: number[]): Contour[]; size(value: [number, number]): Contours; thresholds(value: number[]): Contours };
  export function contours(): Contours;
}
declare module "d3-chord" {
  export type ChordGroup = { index: number; startAngle: number; endAngle: number; value: number };
  export type ChordDatum = { source: ChordGroup; target: ChordGroup };
  type Chords = ChordDatum[] & { groups: ChordGroup[] };
  type Chord = { (matrix: number[][]): Chords; padAngle(value: number): Chord; sortSubgroups(value: (a: number, b: number) => number): Chord };
  export function chord(): Chord;
  type Ribbon = { (data: ChordDatum): string; radius(value: number): Ribbon };
  export function ribbon(): Ribbon;
}
declare module "d3-geo" {
  export type Projection = { (point: [number, number]): [number, number]; rotate(value: [number, number, number?]): Projection; scale(value: number): Projection; translate(value: [number, number]): Projection; clipAngle(value: number): Projection };
  export function geoOrthographic(): Projection;
  export function geoPath(projection: Projection): (object: unknown) => string | null;
  export function geoGraticule10(): unknown;
  export function geoDistance(a: [number, number], b: [number, number]): number;
  export function geoInterpolate(a: [number, number], b: [number, number]): (t: number) => [number, number];
}
