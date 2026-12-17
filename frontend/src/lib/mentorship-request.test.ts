import { describe, expect, it } from "vitest";
import {
  buildMentorshipReturnTo,
  parseMentorshipReturnTo,
} from "./mentorship-request";

const selection = {
  mentorId: "mentor-1",
  scheduledAt: "2026-11-16T19:00",
  durationMin: 60,
};

describe("mentorship-request", () => {
  it("round-trips a selection with percent-encoded time colons", () => {
    const returnTo = buildMentorshipReturnTo(selection);

    expect(returnTo).toBe(
      "/participe/mentoria?mentor=mentor-1&slot=2026-11-16T19%3A00&duration=60",
    );
    expect(returnTo).not.toContain("19:00");
    expect(
      parseMentorshipReturnTo(new URL(returnTo, "https://codaqui.dev").search),
    ).toEqual(selection);
  });

  it("ignores unknown parameters without adding them to the selection", () => {
    expect(
      parseMentorshipReturnTo(
        "?mentor=mentor-1&slot=2026-11-16T19%3A00&duration=60&email=private%40example.test&unknown=x",
      ),
    ).toEqual(selection);
  });

  it.each([
    "",
    "?slot=2026-11-16T19%3A00&duration=60",
    "?mentor=mentor-1&duration=60",
    "?mentor=mentor-1&slot=2026-11-16T19%3A00",
    "?mentor=mentor-1&slot=invalid&duration=60",
    "?mentor=mentor-1&slot=2026-11-16T19%3A00&duration=14",
    "?mentor=mentor-1&slot=2026-11-16T19%3A00&duration=241",
    "?mentor=mentor-1&slot=2026-11-16T19%3A00&duration=1.5",
  ])("rejects an invalid return payload: %s", (search) => {
    expect(parseMentorshipReturnTo(search)).toBeNull();
  });
});
