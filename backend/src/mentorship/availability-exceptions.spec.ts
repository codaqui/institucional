import {
  addDays,
  exceptionBlocks,
  firstRelevantDate,
  type ExceptionWindow,
} from './availability-exceptions';

const SAO_PAULO = 'America/Sao_Paulo';
const NEW_YORK = 'America/New_York';

const exception = (
  startDate: string,
  endDate = startDate,
  window: [string, string] | null = null,
  timeZone = SAO_PAULO,
): ExceptionWindow => ({
  startDate,
  endDate,
  startTime: window?.[0] ?? null,
  endTime: window?.[1] ?? null,
  timeZone,
});

/** Sessão que começa em `start` (ISO em UTC) e dura `minutes`. */
const blocks = (
  target: ExceptionWindow,
  start: string,
  minutes = 60,
): boolean => {
  const startAt = new Date(start);
  return exceptionBlocks(
    target,
    startAt,
    new Date(startAt.getTime() + minutes * 60_000),
  );
};

describe('addDays', () => {
  it.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2026-08-12', 0, '2026-08-12'],
  ])('%s %+d dia(s) = %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });
});

describe('firstRelevantDate', () => {
  it('returns the previous UTC day so zones behind UTC keep the exception that is still running', () => {
    expect(firstRelevantDate(new Date('2026-06-10T00:30:00Z'))).toBe(
      '2026-06-09',
    );
    expect(firstRelevantDate(new Date('2027-01-01T12:00:00Z'))).toBe(
      '2026-12-31',
    );
  });
});

describe('exceptionBlocks', () => {
  describe('full day', () => {
    // Natal em São Paulo (UTC-3): de 25/12 03:00Z a 26/12 03:00Z.
    const holiday = exception('2026-12-25');

    it.each([
      [
        '2026-12-25T02:00:00Z',
        60,
        false,
        'ends exactly at the local midnight that opens the holiday',
      ],
      [
        '2026-12-25T02:30:00Z',
        60,
        true,
        'crosses the local midnight into the holiday',
      ],
      ['2026-12-25T22:00:00Z', 60, true, 'sits in the evening of the holiday'],
      ['2026-12-26T02:00:00Z', 60, true, 'is the last hour of the holiday'],
      [
        '2026-12-26T03:00:00Z',
        60,
        false,
        'starts at the local midnight that closes the holiday',
      ],
    ])(
      'session at %s for %i min: blocked=%s (%s)',
      (start, minutes, expected) => {
        expect(blocks(holiday, start, minutes)).toBe(expected);
      },
    );

    it('blocks every day of a date range and nothing outside it', () => {
      const recess = exception('2026-12-24', '2027-01-02');

      expect(blocks(recess, '2026-12-23T22:00:00Z')).toBe(false);
      expect(blocks(recess, '2026-12-24T22:00:00Z')).toBe(true);
      expect(blocks(recess, '2026-12-28T22:00:00Z')).toBe(true);
      expect(blocks(recess, '2027-01-02T22:00:00Z')).toBe(true);
      expect(blocks(recess, '2027-01-03T03:00:00Z')).toBe(false);
    });

    it('uses the exception time zone, not the one the session was booked in', () => {
      // 12/08 em Tóquio (UTC+9): de 11/08 15:00Z a 12/08 15:00Z.
      const tokyoDay = exception(
        '2026-08-12',
        '2026-08-12',
        null,
        'Asia/Tokyo',
      );

      expect(blocks(tokyoDay, '2026-08-11T22:00:00Z')).toBe(true); // 19:00 de 11/08 em São Paulo
      expect(blocks(tokyoDay, '2026-08-12T22:00:00Z')).toBe(false); // 19:00 de 12/08 em São Paulo
    });
  });

  describe('partial day', () => {
    // Evento das 14:00 às 16:00 em São Paulo: 17:00Z a 19:00Z.
    const event = exception('2026-08-12', '2026-08-12', ['14:00', '16:00']);

    it.each([
      ['2026-08-12T16:00:00Z', 60, false, 'ends when the window starts'],
      ['2026-08-12T16:30:00Z', 60, true, 'overlaps the start of the window'],
      ['2026-08-12T17:30:00Z', 30, true, 'sits inside the window'],
      ['2026-08-12T16:00:00Z', 240, true, 'contains the whole window'],
      ['2026-08-12T18:30:00Z', 60, true, 'overlaps the end of the window'],
      ['2026-08-12T19:00:00Z', 60, false, 'starts when the window ends'],
      ['2026-08-13T17:30:00Z', 30, false, 'is the same hour on the next day'],
    ])(
      'session at %s for %i min: blocked=%s (%s)',
      (start, minutes, expected) => {
        expect(blocks(event, start, minutes)).toBe(expected);
      },
    );

    it('repeats the window on each day of the range and frees the rest of those days', () => {
      const lunch = exception('2026-08-10', '2026-08-14', ['12:00', '13:00']);

      for (const day of ['10', '12', '14']) {
        expect(blocks(lunch, `2026-08-${day}T15:00:00Z`)).toBe(true);
      }
      expect(blocks(lunch, '2026-08-12T17:00:00Z')).toBe(false);
      expect(blocks(lunch, '2026-08-09T15:00:00Z')).toBe(false);
      expect(blocks(lunch, '2026-08-15T15:00:00Z')).toBe(false);
    });

    it('blocks a session that crosses midnight into a window on the next day', () => {
      // Sessão das 23:30 de 11/08 à 00:30 de 12/08, em São Paulo.
      const lateSession = '2026-08-12T02:30:00Z';

      expect(
        blocks(
          exception('2026-08-12', '2026-08-12', ['00:00', '01:00']),
          lateSession,
        ),
      ).toBe(true);
      expect(
        blocks(
          exception('2026-08-11', '2026-08-11', ['00:00', '01:00']),
          lateSession,
        ),
      ).toBe(false);
    });
  });

  describe('daylight saving time', () => {
    it('blocks the 23 hours of the day the clocks go forward', () => {
      // 08/03/2026 em Nova York: de 05:00Z (EST) a 04:00Z do dia 9 (EDT).
      const springForward = exception(
        '2026-03-08',
        '2026-03-08',
        null,
        NEW_YORK,
      );

      expect(blocks(springForward, '2026-03-08T04:30:00Z', 30)).toBe(false);
      expect(blocks(springForward, '2026-03-08T05:00:00Z', 30)).toBe(true);
      expect(blocks(springForward, '2026-03-09T03:30:00Z', 30)).toBe(true);
      expect(blocks(springForward, '2026-03-09T04:00:00Z', 30)).toBe(false);
    });

    it('blocks the 25 hours of the day the clocks go back', () => {
      // 01/11/2026 em Nova York: de 04:00Z (EDT) a 05:00Z do dia 2 (EST).
      const fallBack = exception('2026-11-01', '2026-11-01', null, NEW_YORK);

      expect(blocks(fallBack, '2026-11-01T03:30:00Z', 30)).toBe(false);
      expect(blocks(fallBack, '2026-11-01T04:00:00Z', 30)).toBe(true);
      expect(blocks(fallBack, '2026-11-02T04:30:00Z', 30)).toBe(true);
      expect(blocks(fallBack, '2026-11-02T05:00:00Z', 30)).toBe(false);
    });

    it('uses the post-transition offset immediately after the clocks go back', () => {
      const window = exception(
        '2027-11-07',
        '2027-11-07',
        ['02:15', '02:45'],
        NEW_YORK,
      );

      expect(blocks(window, '2027-11-07T06:20:00Z', 10)).toBe(false);
      expect(blocks(window, '2027-11-07T07:20:00Z', 10)).toBe(true);
    });

    it.each([
      ['2027-11-07T05:05:00Z', false],
      ['2027-11-07T05:20:00Z', true],
      ['2027-11-07T06:00:00Z', false],
      ['2027-11-07T06:20:00Z', true],
      ['2027-11-07T06:50:00Z', false],
    ])(
      'blocks both occurrences of an ambiguous local window at %s',
      (start, expected) => {
        const window = exception(
          '2027-11-07',
          '2027-11-07',
          ['01:15', '01:45'],
          NEW_YORK,
        );

        expect(blocks(window, start, 10)).toBe(expected);
      },
    );

    it('places a partial window with the offset in force on that day', () => {
      // 09:00 às 10:00 em Nova York: 14:00Z no dia 7 (EST), 13:00Z no dia 8 (EDT).
      const window = exception(
        '2026-03-07',
        '2026-03-08',
        ['09:00', '10:00'],
        NEW_YORK,
      );

      expect(blocks(window, '2026-03-07T14:00:00Z')).toBe(true);
      expect(blocks(window, '2026-03-07T13:00:00Z')).toBe(false);
      expect(blocks(window, '2026-03-08T13:00:00Z')).toBe(true);
      expect(blocks(window, '2026-03-08T14:00:00Z')).toBe(false);
    });
  });
});
