import { addDays, daysBetween, formatDay, isValidDate, startOfWeek, toLocalDate, weekdayIndex } from './dates';

describe('dates', () => {
  it('adds days across month, year and leap-day boundaries', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('is not affected by daylight saving changes', () => {
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
    expect(daysBetween('2026-03-28', '2026-11-01')).toBe(218);
  });

  it('counts days between two dates in either direction', () => {
    expect(daysBetween('2026-12-07', '2026-12-14')).toBe(7);
    expect(daysBetween('2026-12-14', '2026-12-07')).toBe(-7);
  });

  it('numbers weekdays from Monday = 0', () => {
    expect(weekdayIndex('2026-12-07')).toBe(0);
    expect(weekdayIndex('2026-12-13')).toBe(6);
  });

  it('finds the Monday that starts a week', () => {
    expect(startOfWeek('2026-12-13')).toBe('2026-12-07');
    expect(startOfWeek('2026-12-07')).toBe('2026-12-07');
    expect(startOfWeek('2027-01-01')).toBe('2026-12-28');
  });

  it('formats a short day label', () => {
    expect(formatDay('2026-12-07')).toBe('Mon 7 Dec');
  });

  it('rejects malformed and impossible dates', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(/Invalid date/);
    expect(() => addDays('7-12-2026', 1)).toThrow(/Invalid date/);
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('2026-02-28')).toBe(true);
  });

  it('reads the local calendar date, not the UTC one', () => {
    expect(toLocalDate(new Date(2026, 11, 7, 23, 30))).toBe('2026-12-07');
    expect(toLocalDate(new Date(2026, 11, 8, 0, 15))).toBe('2026-12-08');
  });
});
