import {
  parseDateTimeLocal,
  parseDateTimeLocalCandidates,
} from '../events/events.service';

/** Campos da exceção que decidem o bloqueio. */
export interface ExceptionWindow {
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  timeZone: string;
}

/** Soma dias a uma data YYYY-MM-DD, sem depender de fuso. */
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * Primeira data que ainda pode bloquear algo a partir de `now`: a véspera em
 * UTC, para cobrir os fusos atrasados em relação ao UTC. Exceção que
 * terminou antes disso já passou.
 */
export function firstRelevantDate(now = new Date()): string {
  return addDays(now.toISOString().slice(0, 10), -1);
}

/**
 * Diz se a exceção cobre alguma parte de [startAt, endAt). Dia inteiro vale
 * da meia-noite do primeiro dia até a meia-noite seguinte ao último, no fuso
 * da exceção (em troca de horário de verão o dia tem 23 h ou 25 h). Horário
 * parcial se repete em cada dia do intervalo.
 */
export function exceptionBlocks(
  exception: ExceptionWindow,
  startAt: Date,
  endAt: Date,
): boolean {
  const at = (date: string, time: string) =>
    parseDateTimeLocal(`${date}T${time}`, exception.timeZone);
  const allAt = (date: string, time: string) =>
    parseDateTimeLocalCandidates(`${date}T${time}`, exception.timeZone);
  const { startTime, endTime } = exception;
  if (!startTime || !endTime) {
    return (
      startAt < at(addDays(exception.endDate, 1), '00:00') &&
      endAt > at(exception.startDate, '00:00')
    );
  }
  // A janela começa e termina no mesmo dia, então só o dia local em que a
  // sessão começa e o seguinte (sessão que cruza a meia-noite) podem tocá-la.
  const localDay = startAt.toLocaleDateString('en-CA', {
    timeZone: exception.timeZone,
  });
  return [localDay, addDays(localDay, 1)]
    .filter((day) => day >= exception.startDate && day <= exception.endDate)
    .some((day) => {
      const starts = allAt(day, startTime);
      const ends = allAt(day, endTime);
      if (starts.length > 1 && ends.length > 1) {
        return starts.some(
          (start, index) =>
            ends[index] && startAt < ends[index] && endAt > start,
        );
      }
      return starts.some((start) =>
        ends.some((end) => startAt < end && endAt > start),
      );
    });
}
