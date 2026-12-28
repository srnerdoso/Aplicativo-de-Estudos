import { describe, expect, it } from "vitest";
import type { Clock } from "../../../application/shared";
import {
  calculateTrashRetention,
  TRASH_RETENTION_DAYS,
} from "../trash-retention";

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const BASE_ISO = "2026-12-01T12:00:00.000Z";
const BASE_MS = Date.parse(BASE_ISO);

function fixedClock(nowMs: number): Clock {
  return {
    nowIso: () => new Date(nowMs).toISOString(),
  };
}

describe("calculateTrashRetention", () => {
  it("returns 30 days remaining when trashed at current instant", () => {
    expect(TRASH_RETENTION_DAYS).toBe(30);
    expect(calculateTrashRetention(BASE_ISO, fixedClock(BASE_MS))).toEqual({
      status: "remaining",
      daysRemaining: 30,
    });
  });

  it("returns 30 days remaining when clock is slightly behind trashedAt", () => {
    expect(
      calculateTrashRetention(BASE_ISO, fixedClock(BASE_MS - 5 * 60 * 1000)),
    ).toEqual({
      status: "remaining",
      daysRemaining: 30,
    });
  });

  it("returns 30 days remaining when trashed 1 hour ago", () => {
    expect(
      calculateTrashRetention(BASE_ISO, fixedClock(BASE_MS + MS_PER_HOUR)),
    ).toEqual({
      status: "remaining",
      daysRemaining: 30,
    });
  });

  it("returns 29 days remaining when trashed 1 day ago", () => {
    expect(
      calculateTrashRetention(BASE_ISO, fixedClock(BASE_MS + MS_PER_DAY)),
    ).toEqual({
      status: "remaining",
      daysRemaining: 29,
    });
  });

  it("returns 1 day remaining when exactly 24 hours remain", () => {
    expect(
      calculateTrashRetention(BASE_ISO, fixedClock(BASE_MS + 29 * MS_PER_DAY)),
    ).toEqual({
      status: "remaining",
      daysRemaining: 1,
    });
  });

  it("returns 1 day remaining when less than 24 hours remain", () => {
    const almostExpired = BASE_MS + 30 * MS_PER_DAY - 60 * 1000;
    expect(calculateTrashRetention(BASE_ISO, fixedClock(almostExpired))).toEqual(
      {
        status: "remaining",
        daysRemaining: 1,
      },
    );
  });

  it("returns expired with 0 days remaining at the exact 30-day boundary", () => {
    expect(
      calculateTrashRetention(BASE_ISO, fixedClock(BASE_MS + 30 * MS_PER_DAY)),
    ).toEqual({
      status: "expired",
      daysRemaining: 0,
    });
  });

  it("returns expired with 0 days remaining after 30 days have passed", () => {
    expect(
      calculateTrashRetention(BASE_ISO, fixedClock(BASE_MS + 31 * MS_PER_DAY)),
    ).toEqual({
      status: "expired",
      daysRemaining: 0,
    });
  });

  it("returns null for null, empty, or invalid trashedAt timestamps", () => {
    const clock = fixedClock(BASE_MS);
    expect(calculateTrashRetention(null, clock)).toBeNull();
    expect(calculateTrashRetention("", clock)).toBeNull();
    expect(calculateTrashRetention("   ", clock)).toBeNull();
    expect(calculateTrashRetention("not-a-date", clock)).toBeNull();
  });

  it("returns null when clock returns an invalid ISO timestamp", () => {
    const invalidClock: Clock = { nowIso: () => "invalid-iso" };
    expect(calculateTrashRetention(BASE_ISO, invalidClock)).toBeNull();
  });
});
