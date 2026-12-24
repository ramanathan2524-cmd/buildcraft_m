/**
 * Traditional Vastu placement checks. A preference, not an engineering rule.
 * Published guides disagree on several rooms; where they do, the direction is
 * listed as acceptable instead of to be avoided.
 */
export const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export type Zone = Direction | 'C';

export interface RoomRule { key: string; label: string; best: Zone[]; ok: Zone[]; why: string }
export const ROOM_RULES: RoomRule[] = [
  { key: 'entrance', label: 'Main entrance', best: ['N', 'E', 'NE'], ok: ['W', 'NW', 'SE'], why: 'North, east or north-east brings in morning light.' },
  { key: 'living', label: 'Living room', best: ['N', 'E', 'NE'], ok: ['NW', 'W', 'S', 'SE', 'C'], why: 'Kept to the lighter north and east sides.' },
  { key: 'kitchen', label: 'Kitchen', best: ['SE'], ok: ['NW', 'E', 'S'], why: 'South-east is the fire corner.' },
  { key: 'dining', label: 'Dining', best: ['W', 'E'], ok: ['N', 'NW', 'S', 'SE', 'NE', 'C'], why: 'West or east, close to the kitchen.' },
  { key: 'main_bedroom', label: 'Main bedroom', best: ['SW'], ok: ['S', 'W', 'NW'], why: 'South-west is the settled, heavy corner.' },
  { key: 'bedroom', label: 'Bedroom', best: ['W', 'NW', 'S'], ok: ['N', 'E', 'SW', 'SE'], why: 'West for children, north-west for guests.' },
  { key: 'prayer', label: 'Prayer room', best: ['NE'], ok: ['E', 'N', 'W'], why: 'North-east is the prayer corner.' },
  { key: 'toilet', label: 'Toilet or bath', best: ['NW'], ok: ['W', 'S', 'SE', 'E', 'N'], why: 'North-west. Guides agree on keeping it out of the north-east and the centre.' },
  { key: 'stairs', label: 'Staircase', best: ['S', 'W', 'SW'], ok: ['SE', 'NW', 'N', 'E'], why: 'South or west, where weight belongs.' },
  { key: 'study', label: 'Study or office', best: ['N', 'E', 'W'], ok: ['NE', 'NW', 'S', 'SW', 'SE'], why: 'North, east or west.' },
  { key: 'store', label: 'Store room', best: ['SW', 'S', 'W'], ok: ['NW', 'SE', 'N', 'E'], why: 'Heavy things go south and west.' },
  { key: 'sump', label: 'Underground water tank', best: ['NE'], ok: ['N', 'E'], why: 'Water below ground goes north-east.' },
  { key: 'overhead_tank', label: 'Overhead water tank', best: ['SW'], ok: ['W', 'S', 'NW'], why: 'The heavy tank goes south-west.' },
  { key: 'septic', label: 'Septic tank', best: ['NW', 'W'], ok: ['N', 'E', 'S', 'SE'], why: 'West or north-west of the house.' },
  { key: 'parking', label: 'Parking', best: ['NW', 'SE'], ok: ['N', 'E', 'S', 'W', 'SW'], why: 'North-west or south-east.' },
  { key: 'open', label: 'Open space or courtyard', best: ['C', 'N', 'E', 'NE'], ok: ['S', 'W', 'NW', 'SE', 'SW'], why: 'Keep the centre, north and east open.' },
];
export const ROOM_KEYS = ROOM_RULES.map((r) => r.key);
const NAMES: Record<Zone, string> = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west', C: 'centre' };

export interface Frame { x: number; y: number; w: number; h: number }
export interface Room { kind: string; x: number; y: number; label?: string }
export type Verdict = 'good' | 'ok' | 'avoid';
export interface Finding { zone: Zone; verdict: Verdict; text: string }

/** The compass zone of a page position. x and y run from 0 to 1, from the top left of the drawing. */
export function zoneAt(point: { x: number; y: number }, frame: Frame, top: Direction): Zone {
  const third = (v: number) => Math.min(2, Math.max(0, Math.floor(v * 3)));
  const col = third((point.x - frame.x) / frame.w);
  const row = third((point.y - frame.y) / frame.h);
  if (col === 1 && row === 1) return 'C';
  // Clockwise around the page from the top middle.
  const ring = [[0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [1, 0], [0, 0]].findIndex(([r, c]) => r === row && c === col);
  return DIRECTIONS[(DIRECTIONS.indexOf(top) + ring) % 8];
}

export function checkRooms(rooms: Room[], frame: Frame, top: Direction | null): Finding[] | null {
  if (!top) return null;
  return rooms.map((room) => {
    const rule = ROOM_RULES.find((r) => r.key === room.kind)!;
    const zone = zoneAt(room, frame, top);
    if (rule.best.includes(zone)) return { zone, verdict: 'good', text: `Good in the ${NAMES[zone]}.` };
    const better = rule.best.map((b) => NAMES[b]).join(', ').replace(/, ([^,]*)$/, ' or $1');
    if (rule.ok.includes(zone)) return { zone, verdict: 'ok', text: `Acceptable in the ${NAMES[zone]}. Best is ${better}.` };
    return { zone, verdict: 'avoid', text: `Usually avoided in the ${NAMES[zone]}. Better in the ${better}.` };
  });
}
