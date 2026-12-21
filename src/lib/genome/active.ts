import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
export const PILOT_SNAPSHOT = 'pilot-20261204T154929495326Z';
export const EXPANSION_SNAPSHOT = 'expansion-20261205T034639386550Z';
const pointer = path.join(process.cwd(), 'data/active.json');
export const SNAPSHOT: string = process.env.VANDYGENOME_SNAPSHOT || (existsSync(pointer) ? JSON.parse(readFileSync(pointer,'utf8')).snapshot : PILOT_SNAPSHOT);
export const validSnapshot = (value: string) => /^(pilot|expansion|corpus)-[0-9TZ]+$/.test(value);
if (!validSnapshot(SNAPSHOT)) throw new Error('Invalid active snapshot name');
