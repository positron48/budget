import { describe, expect, it } from "vitest";
import {
  encouragement,
  enterVersion,
  gifts,
  goal,
  isProgress,
  pat,
} from "../ui/affection";

describe("kitten", () => {
  const start = { hearts: 0, version: "1.1.2", gift: 0 };
  it("caps hearts at 100 and keeps the earned reward on replay and relaunch", () => {
    let value = start;
    for (let i = 0; i < 132; i++) value = pat(value);
    expect(value.hearts).toBe(100);
    expect(pat(value)).toBe(value);
    expect(enterVersion(value, "1.1.2")).toBe(value);
    expect(isProgress(JSON.parse(JSON.stringify(value)))).toBe(true);
    for (const hearts of [-1, 0.5, 101, "10", null])
      expect(isProgress({ ...start, hearts })).toBe(false);
  });
  it("carries partial progress across upgrades and rotates earned scenes once per version", () => {
    const partial = enterVersion({ ...start, hearts: 97 }, "1.1.3");
    expect(partial).toEqual({ hearts: 97, gift: 0, version: "1.1.3" });
    let value = pat(pat(pat(partial)));
    const seen = new Set<string>();
    for (let i = 0; i < gifts.length; i++) {
      seen.add(gifts[value.gift].scene);
      const version = "1.2." + i;
      value = enterVersion(value, version);
      expect(enterVersion(value, version)).toBe(value);
      expect(value.hearts).toBe(goal);
    }
    expect(seen.size).toBe(gifts.length);
    expect(value.gift).toBe(0);
  });
  it("encourages the last few taps without revealing the target", () => {
    for (let hearts = 0; hearts < goal; hearts++) {
      expect(encouragement(hearts)).not.toMatch(
        /\d|половин|четверт|ещё одно|сюрприз/i,
      );
    }
    expect(encouragement(96)).toContain("Чуть-чуть");
  });
});
