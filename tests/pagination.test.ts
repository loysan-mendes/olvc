import { describe, expect, it, vi } from "vitest";
import { readAllRows } from "../src/lib/supabase/pagination";

describe("staff report pagination", () => {
  it("reads every row even when the API returns less than the requested page size", async () => {
    const records = Array.from({ length: 1203 }, (_, index) => ({ id: `${index}` }));
    const readPage = vi.fn(async (from: number, to: number) => ({
      data: records.slice(from, Math.min(to + 1, from + 400)), count: records.length, error: null,
    }));
    expect(await readAllRows(readPage)).toEqual(records);
    expect(readPage.mock.calls.map(([from]) => from)).toEqual([0, 400, 800, 1200]);
  });

  it("rejects a partial report if the API stops before the counted rows", async () => {
    const readPage = vi.fn()
      .mockResolvedValueOnce({ data: [{ id: "one" }], count: 2, error: null })
      .mockResolvedValueOnce({ data: [], count: 2, error: null });
    await expect(readAllRows(readPage)).rejects.toThrow("The records changed");
  });

  it("rejects overlapping pages even when the total stays the same", async () => {
    const readPage = vi.fn()
      .mockResolvedValueOnce({ data: [{ id: "one" }], count: 2, error: null })
      .mockResolvedValueOnce({ data: [{ id: "one" }], count: 2, error: null });
    await expect(readAllRows(readPage)).rejects.toThrow("overlapping pages");
  });
});
