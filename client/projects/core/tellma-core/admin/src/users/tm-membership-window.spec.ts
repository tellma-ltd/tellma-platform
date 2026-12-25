// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  type TmMembershipWindowText,
  type TmMembershipWindowWords,
  tmMembershipWindowAt,
  tmMembershipWindowText,
  tmNextWindowBoundary,
  tmWindowDraft,
  tmWindowWrites,
} from './tm-membership-window';

// A role membership's window: where it stands at an instant, its words in
// the display zone, the next instant any window changes standing, and what
// the window editor's choices write.

/** The display zone the tests read in: three hours ahead of UTC, all year. */
const ZONE = 'Asia/Riyadh';

/** 09:00 on 20 Nov 2026 in the display zone. */
const NOW = Date.parse('2026-11-20T09:00:00+03:00');

/** The English texts, with their arguments spelled into them. */
const TEXTS: Readonly<Record<TmMembershipWindowText, string>> = {
  permanent: 'Permanent',
  scheduled: 'Scheduled · {start}–{end} ({zone})',
  scheduledFrom: 'Scheduled from {start} ({zone})',
  activeUntil: 'Active until {end}',
  activeSince: 'Active since {start}',
  expired: 'Expired',
};

/** Words that write instants as wall times in the display zone, so the tests read them plainly. */
const WORDS: TmMembershipWindowWords = {
  timeZone: ZONE,
  dateTime: (at) => wall(at).replace('T', ' '),
  time: (at) => wall(at).slice(11),
  zone: () => 'GMT+3',
  text: (key, args = {}) => TEXTS[key].replace(/\{(\w+)\}/gu, (_, name: string) => args[name] ?? ''),
};

/**
 * An instant's wall time in the display zone, to the minute.
 *
 * @param at - The instant.
 * @returns Its wall time, such as `2026-11-20T09:00`.
 */
function wall(at: number): string {
  return new Date(at + 3 * 3_600_000).toISOString().slice(0, 16);
}

/**
 * A window's words at `NOW`.
 *
 * @param startsAt - The start.
 * @param endsAt - The end.
 * @returns The words.
 */
function words(startsAt: string | null, endsAt: string | null): string {
  return tmMembershipWindowText(tmMembershipWindowAt({ startsAt, endsAt }, NOW), NOW, WORDS);
}

describe('a role membership window', () => {
  describe('words, in the display zone', () => {
    it('says Permanent with no bound', () => {
      expect(words(null, null)).toBe('Permanent');
    });

    it('says when a scheduled window runs, the end as a time alone on the start day, with the offset', () => {
      expect(words('2026-11-20T14:00:00+03:00', '2026-11-20T15:00:00+03:00')).toBe('Scheduled · 2026-11-20 14:00–15:00 (GMT+3)');
    });

    it('gives a scheduled end its date when it falls on another day', () => {
      expect(words('2026-11-20T14:00:00+03:00', '2026-11-22T10:00:00+03:00')).toBe('Scheduled · 2026-11-20 14:00–2026-11-22 10:00 (GMT+3)');
    });

    it('says from when a scheduled window with no end runs', () => {
      expect(words('2026-11-21T08:30:00+03:00', null)).toBe('Scheduled from 2026-11-21 08:30 (GMT+3)');
    });

    it('says until when an active window runs, as a time when it ends today', () => {
      expect(words('2026-11-20T08:00:00+03:00', '2026-11-20T15:00:00+03:00')).toBe('Active until 15:00');
    });

    it('gives an active end its date when it ends on another day', () => {
      expect(words(null, '2026-11-25T17:00:00+03:00')).toBe('Active until 2026-11-25 17:00');
    });

    it('says since when an active window with no end began', () => {
      expect(words('2026-11-03T09:00:00+03:00', null)).toBe('Active since 2026-11-03 09:00');
    });

    it('says Expired once the end has passed, the end itself included', () => {
      expect(words('2026-11-01T00:00:00+03:00', '2026-11-19T00:00:00+03:00')).toBe('Expired');
      expect(words(null, '2026-11-20T09:00:00+03:00')).toBe('Expired');
    });

    it('reads a window as active from its start, the start itself included', () => {
      expect(tmMembershipWindowAt({ startsAt: '2026-11-20T09:00:00+03:00', endsAt: null }, NOW).kind).toBe('active');
    });
  });

  describe('the next boundary', () => {
    it('is the nearest start or end still ahead among the windows', () => {
      const windows = [
        { startsAt: '2026-11-20T14:00:00+03:00', endsAt: '2026-11-20T15:00:00+03:00' },
        { startsAt: null, endsAt: '2026-11-20T11:00:00+03:00' },
        { startsAt: '2026-11-19T00:00:00+03:00', endsAt: null },
      ];
      expect(tmNextWindowBoundary(windows, NOW)).toBe(Date.parse('2026-11-20T11:00:00+03:00'));
    });

    it('is each window state next boundary in turn', () => {
      const scheduled = { startsAt: '2026-11-20T14:00:00+03:00', endsAt: '2026-11-20T15:00:00+03:00' };
      const start = Date.parse(scheduled.startsAt);
      const end = Date.parse(scheduled.endsAt);
      // Scheduled: its start; active: its end; expired: none.
      expect(tmNextWindowBoundary([scheduled], NOW)).toBe(start);
      expect(tmNextWindowBoundary([scheduled], start)).toBe(end);
      expect(tmNextWindowBoundary([scheduled], end)).toBeNull();
    });

    it('is none for permanent windows', () => {
      expect(tmNextWindowBoundary([{ startsAt: null, endsAt: null }, {}], NOW)).toBeNull();
    });
  });

  describe("the editor's writes", () => {
    /** The commit instant: 09:07:42 in the display zone. */
    const COMMIT = Date.parse('2026-11-20T09:07:42+03:00');

    it('writes both bounds null for Permanent', () => {
      expect(tmWindowWrites({ limited: false, start: 'now', startsAt: null, end: '1h', endsAt: null }, COMMIT, ZONE)).toEqual({ startsAt: null, endsAt: null });
    });

    it('writes Now as the commit instant cut to the minute, in the display zone', () => {
      const window = tmWindowWrites({ limited: true, start: 'now', startsAt: null, end: '1h', endsAt: null }, COMMIT, ZONE);
      expect(window).toEqual({ startsAt: '2026-11-20T09:07:00+03:00', endsAt: '2026-11-20T10:07:00+03:00' });
    });

    it.each([
      ['1h', '2026-11-20T10:07:00+03:00'],
      ['4h', '2026-11-20T13:07:00+03:00'],
      ['1d', '2026-11-21T09:07:00+03:00'],
      ['1w', '2026-11-27T09:07:00+03:00'],
    ] as const)('writes the %s duration after a Now start', (end, endsAt) => {
      expect(tmWindowWrites({ limited: true, start: 'now', startsAt: null, end, endsAt: null }, COMMIT, ZONE).endsAt).toBe(endsAt);
    });

    it('counts a duration from a chosen start', () => {
      const window = tmWindowWrites({ limited: true, start: 'at', startsAt: '2026-12-01T08:00:00+03:00', end: '4h', endsAt: null }, COMMIT, ZONE);
      expect(window).toEqual({ startsAt: '2026-12-01T08:00:00+03:00', endsAt: '2026-12-01T12:00:00+03:00' });
    });

    it('writes Custom and a chosen start as they are', () => {
      const window = tmWindowWrites(
        { limited: true, start: 'at', startsAt: '2026-12-01T08:00:00+03:00', end: 'custom', endsAt: '2026-12-02T18:30:00+03:00' },
        COMMIT,
        ZONE,
      );
      expect(window).toEqual({ startsAt: '2026-12-01T08:00:00+03:00', endsAt: '2026-12-02T18:30:00+03:00' });
    });

    it('reopens a stored window as Custom, which writes it back unchanged', () => {
      const stored = { startsAt: '2026-12-01T08:00:00+03:00', endsAt: '2026-12-02T18:30:00+03:00' };
      const draft = tmWindowDraft(stored);
      expect(draft).toEqual({ limited: true, start: 'at', startsAt: stored.startsAt, end: 'custom', endsAt: stored.endsAt });
      expect(tmWindowWrites(draft, COMMIT, ZONE)).toEqual(stored);
    });

    it('reopens a window whose end is a duration after its start as that duration, counted from the stored start', () => {
      const stored = { startsAt: '2026-12-01T08:00:00+03:00', endsAt: '2026-12-01T12:00:00+03:00' };
      const draft = tmWindowDraft(stored);
      expect(draft).toEqual({ limited: true, start: 'at', startsAt: stored.startsAt, end: '4h', endsAt: stored.endsAt });
      expect(tmWindowWrites(draft, COMMIT, ZONE)).toEqual(stored);
      // A week, and an open start, which has no span to read.
      expect(tmWindowDraft({ startsAt: stored.startsAt, endsAt: '2026-12-08T08:00:00+03:00' }).end).toBe('1w');
      expect(tmWindowDraft({ startsAt: null, endsAt: stored.endsAt }).end).toBe('custom');
    });

    it("writes a duration window back exactly as the server sent it, until its start or its end changes", () => {
      // The server writes seven fraction digits, at the offset it stored.
      const stored = { startsAt: '2026-12-01T05:00:00.0000000+00:00', endsAt: '2026-12-01T09:00:00.0000000+00:00' };
      const draft = tmWindowDraft(stored);
      expect(draft.end).toBe('4h');
      expect(tmWindowWrites(draft, COMMIT, ZONE)).toEqual(stored);
      // Another duration, or another start, writes a new end.
      expect(tmWindowWrites({ ...draft, end: '1h' }, COMMIT, ZONE).endsAt).toBe('2026-12-01T09:00:00+03:00');
      expect(tmWindowWrites({ ...draft, startsAt: '2026-12-01T09:00:00+03:00' }, COMMIT, ZONE).endsAt).toBe('2026-12-01T13:00:00+03:00');
      expect(tmWindowWrites({ ...draft, start: 'now' }, COMMIT, ZONE).endsAt).toBe('2026-11-20T13:07:00+03:00');
    });

    it('opens a permanent window as Permanent, which turns Time-limited from Now for an hour', () => {
      expect(tmWindowDraft({ startsAt: null, endsAt: null })).toEqual({ limited: false, start: 'now', startsAt: null, end: '1h', endsAt: null });
    });
  });
});
