// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  beatInterval, coin, dice, displaySeconds, elapsedMilliseconds, randomChoice, randomNumbers,
  remainingMilliseconds, timeDuration, uniformRandomIndex, zonedTime,
} from './utility-core';
const source = (...value: number[]) => () => value.shift()!;

describe('secure random utilities', () => {
  it('rejects the incomplete uint32 tail to avoid modulo bias', () => {
    expect(uniformRandomIndex(10, source(4_294_967_295, 4_294_967_289))).toBe(9);
    expect(uniformRandomIndex(1, source(4_294_967_295))).toBe(0);
    expect(() => uniformRandomIndex(0, source(4))).toThrow(/invalid random range/i);
  });
  it('rolls the correct number of dice and maps fair coin outcomes', () => {
    expect(dice(6, 3, source(0, 4, 5))).toEqual([1, 5, 6]);
    expect(coin(() => 0)).toBe('Heads');
    expect(coin(() => 1)).toBe('Tails');
  });
  it('chooses a trimmed entry and does not silently weight duplicates', () => {
    expect(randomChoice('Paper\r\n\n Ink \nScissors', () => 1)).toBe('Ink');
    expect(() => randomChoice('Ink\nPaper\nInk', () => 0)).toThrow(/unique/i);
  });
  it('samples distinct inclusive integers even when all draws are the same index', () => {
    expect(randomNumbers(-1, 1, 3, true, () => 0)).toEqual([-1, 0, 1]);
    expect(randomNumbers(-1, 1, 3, true, floor => floor - 1)).toEqual([1, -1, 0]);
    expect(randomNumbers(13, 13, 3, false, () => 0)).toEqual([13, 13, 13]);
    expect(() => randomNumbers(1, 2, 3, true)).toThrow(/not contain enough/i);
  });
});

describe('time utilities', () => {
  it('computes seconds across midnight only when explicitly selected', () => {
    expect(timeDuration('23:59:30', '00:00:05', true)).toBe(35);
    expect(timeDuration('09:15', '17:40', false)).toBe(30_300);
    expect(displaySeconds(30_300)).toBe('08:25:00');
    expect(() => timeDuration('23:59:30', '00:00:05', false)).toThrow(/next day/i);
  });
  it('accumulates stopwatch segments, ignoring pause time', () => {
    const pausedAt = elapsedMilliseconds(0, 100, 350);
    expect(pausedAt).toBe(250);
    expect(elapsedMilliseconds(pausedAt, null, 500_000)).toBe(250);
    expect(elapsedMilliseconds(pausedAt, 500_000, 500_900)).toBe(1150);
  });
  it('clamps countdown at zero after delayed UI ticks', () => {
    expect(remainingMilliseconds(1000, 200, 500, 750)).toBe(550);
    expect(remainingMilliseconds(1000, 200, 500, 10_000)).toBe(0);
  });
  it('converts fixed seconds into civil zones and local dates', () => {
    const date = new Date('2026-01-01T21:07:05Z');
    expect(zonedTime(date, 'UTC')).toEqual({ clock: '21:07:05', date: 'Thu, 01 Jan 2026' });
    expect(zonedTime(date, 'Asia/Kolkata')).toEqual({ clock: '02:37:05', date: 'Fri, 02 Jan 2026' });
    expect(zonedTime(date, 'America/New_York').clock).toBe('16:07:05');
  });
  it('converts tempo to precise seconds per beat', () => {
    expect(beatInterval(120)).toBe(0.5);
    expect(beatInterval(300)).toBe(0.2);
    expect(() => beatInterval(0)).toThrow(/tempo/i);
  });
});
