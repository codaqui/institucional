export interface MentorshipRequestSelection {
  mentorId: string;
  scheduledAt: string;
  durationMin: number;
}

export function buildMentorshipReturnTo(
  selection: MentorshipRequestSelection,
): string {
  const params = new URLSearchParams({
    mentor: selection.mentorId,
    slot: selection.scheduledAt,
    duration: String(selection.durationMin),
  });
  return `/participe/mentoria?${params.toString()}`;
}

export function parseMentorshipReturnTo(
  search: string,
): MentorshipRequestSelection | null {
  const params = new URLSearchParams(search);
  const mentorId = params.get("mentor")?.trim() ?? "";
  const scheduledAt = params.get("slot") ?? "";
  const durationValue = params.get("duration") ?? "";
  const durationMin = Number(durationValue);
  if (
    !mentorId ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(scheduledAt) ||
    Number.isNaN(Date.parse(scheduledAt)) ||
    !/^\d+$/.test(durationValue) ||
    !Number.isInteger(durationMin) ||
    durationMin < 15 ||
    durationMin > 240
  ) {
    return null;
  }
  return { mentorId, scheduledAt, durationMin };
}
