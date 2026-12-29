import { describe, expect, it } from "vitest";
import { editAmount, groupAmount } from "../ui/amountInput";
import { minor } from "../ui/model";

describe("amount fields", () => {
  it.each([
    ["", ""],
    ["0", "0"],
    ["999", "999"],
    ["1000", "1 000"],
    ["1000000", "1 000 000"],
    ["1234567.80", "1 234 567.80"],
    ["12345,", "12 345,"],
    ["0,0", "0,0"],
    ["1\u00a0234\u202f567,50", "1 234 567,50"],
  ])("formats %s without losing unfinished input", (raw, expected) => {
    expect(groupAmount(raw)).toBe(expected);
    expect(groupAmount(expected)).toBe(expected);
  });
  it("preserves exact minor units for large values", () => {
    expect(minor(groupAmount("99999999999999,99"))).toBe(9999999999999999n);
    expect(minor(groupAmount("1000000,05"))).toBe(100000005n);
  });
  it.each(["-1000", "1 234,567", "1000.,5", "1е3", "100000000000000"])(
    "still rejects %s",
    (raw) => {
      expect(() => minor(groupAmount(raw))).toThrow();
    },
  );
  it("retains the caret when grouping and editing inside a number", () => {
    expect(editAmount("123", "1234", 4, "insertText")).toEqual({
      value: "1 234",
      caret: 5,
    });
    expect(editAmount("1 234", "1 9234", 3, "insertText")).toEqual({
      value: "19 234",
      caret: 2,
    });
    expect(editAmount("1 234", "1 34", 2, "deleteContentBackward")).toEqual({
      value: "134",
      caret: 1,
    });
  });
  it("skips a generated space in either deletion direction", () => {
    expect(editAmount("1 234", "1234", 1, "deleteContentBackward")).toEqual({
      value: "234",
      caret: 0,
    });
    expect(editAmount("1 234", "1234", 1, "deleteContentForward")).toEqual({
      value: "134",
      caret: 1,
    });
  });
});
