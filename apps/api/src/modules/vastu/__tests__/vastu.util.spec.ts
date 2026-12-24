import { describe, expect, it } from 'vitest';
import { ROOM_RULES, checkRooms, zoneAt } from '../vastu.util';

const full = { x: 0, y: 0, w: 1, h: 1 };
describe('vastu', () => {
  it('finds the compass zone, turns with the drawing and uses the building outline', () => {
    expect(zoneAt({ x: 0.9, y: 0.1 }, full, 'N')).toBe('NE');
    expect(zoneAt({ x: 0.9, y: 0.9 }, full, 'N')).toBe('SE');
    expect(zoneAt({ x: 0.5, y: 0.5 }, full, 'E')).toBe('C');
    expect(zoneAt({ x: 0.5, y: 0.1 }, full, 'E')).toBe('E');
    expect(zoneAt({ x: 0.1, y: 0.5 }, full, 'E')).toBe('N');
    expect(zoneAt({ x: 0.9, y: 0.5 }, full, 'NW')).toBe('NE');
    expect(zoneAt({ x: 0.45, y: 0.45 }, { x: 0.4, y: 0.4, w: 0.5, h: 0.5 }, 'N')).toBe('NW');
    expect(zoneAt({ x: 1, y: 1 }, full, 'N')).toBe('SE');
    expect(zoneAt({ x: 0, y: 0.55 }, { x: 0.4, y: 0.4, w: 0.3, h: 0.3 }, 'N')).toBe('W');
  });
  it('judges rooms, and waits for the direction', () => {
    const rooms = [{ kind: 'kitchen', x: 0.9, y: 0.9 }, { kind: 'toilet', x: 0.9, y: 0.1 }, { kind: 'main_bedroom', x: 0.5, y: 0.9 }];
    expect(checkRooms(rooms, full, 'N')!.map((f) => f.verdict)).toEqual(['good', 'avoid', 'ok']);
    expect(checkRooms(rooms, full, null)).toBeNull();
  });
  it('never lists a direction twice for a room', () => {
    for (const r of ROOM_RULES) expect(new Set([...r.best, ...r.ok]).size).toBe(r.best.length + r.ok.length);
  });
});
