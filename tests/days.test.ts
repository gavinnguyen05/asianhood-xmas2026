import { describe, expect, it } from "vitest";
import { aggregate, bestDays, calendarWeeks, dateLabel, isSelectableDay, listDates, selectableDays } from "@/lib/days";

describe("days", () => {
  it("covers Dec 18 2026 to Jan 3 2027 inclusive", () => {
    const d = listDates();
    expect(d[0]).toBe("2026-12-18");
    expect(d.at(-1)).toBe("2027-01-03");
    expect(d).toHaveLength(17);
  });
  it("excludes Christmas, New Year's Eve and New Year's Day from picking", () => {
    expect(selectableDays()).toHaveLength(14);
    expect(isSelectableDay("2026-12-25")).toBe(false);
    expect(isSelectableDay("2026-12-31")).toBe(false);
    expect(isSelectableDay("2027-01-01")).toBe(false);
    expect(isSelectableDay("2026-12-24")).toBe(true);
  });
  it("rejects out-of-range and malformed days", () => {
    for (const d of ["2026-12-17", "2027-01-04", "2026-12-32", "2026-12-18T19:00", "", 20261218, null]) {
      expect(isSelectableDay(d), String(d)).toBe(false);
    }
  });
  it("labels weekdays correctly", () => {
    expect(dateLabel("2026-12-18")).toEqual({ weekday: "Fri", month: "Dec", day: 18 });
    expect(dateLabel("2027-01-03").weekday).toBe("Sun");
  });
  it("lays out three full calendar weeks starting Monday", () => {
    const w = calendarWeeks();
    expect(w).toHaveLength(3);
    expect(w.every((r) => r.length === 7)).toBe(true);
    expect(w[0].slice(0, 4)).toEqual([null, null, null, null]); // Mon-Thu before Fri Dec 18
    expect(w[0][4]).toBe("2026-12-18");
    expect(w[0][6]).toBe("2026-12-20"); // Sunday
    expect(w[2]).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(w.flat().filter(Boolean)).toHaveLength(17);
  });
});

describe("aggregate", () => {
  const people = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const rows = [
    { participantId: "a", date: "2026-12-19" },
    { participantId: "b", date: "2026-12-19" },
    { participantId: "c", date: "2026-12-19" },
    { participantId: "a", date: "2026-12-20" },
    { participantId: "a", date: "2026-12-25" }, // holiday: ignored
  ];
  it("counts per day", () => {
    const agg = aggregate(rows, people);
    expect(agg.get("2026-12-19")).toMatchObject({ count: 3, ids: ["a", "b", "c"] });
    expect(agg.get("2026-12-20")?.count).toBe(1);
    expect(agg.has("2026-12-25")).toBe(false);
    expect(bestDays(agg)[0].date).toBe("2026-12-19");
  });
  it("filters by participant", () => {
    expect(aggregate(rows, people.slice(1)).get("2026-12-20")?.count).toBe(0);
  });
});
