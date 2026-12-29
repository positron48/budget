// Keep the decimal separator and unfinished fractions exactly as typed.
// Invalid text stays visible so that minor() can reject it without silently
// turning a typo or pasted negative amount into a different transaction.
const compact = (value: string) => value.replace(/[ \u00a0\u202f]/g, "");

export function groupAmount(value: string) {
  const match = /^(\d{1,20})([,.]\d*)?$/.exec(compact(value));
  if (!match) return value;
  const [, units, fraction = ""] = match;
  return units.replace(/\B(?=(\d{3})+$)/g, " ") + fraction;
}

export function editAmount(
  previous: string,
  text: string,
  caret: number,
  inputType: string,
) {
  // A soft keyboard can delete a single generated space. Delete the digit
  // on the intended side too, so the caret cannot get stuck at a boundary.
  if (
    previous[caret] === " " &&
    previous.slice(0, caret) + previous.slice(caret + 1) === text
  ) {
    if (inputType === "deleteContentBackward" && caret > 0) {
      text = text.slice(0, caret - 1) + text.slice(caret);
      caret--;
    } else if (inputType === "deleteContentForward") {
      text = text.slice(0, caret) + text.slice(caret + 1);
    }
  }
  const value = groupAmount(text);
  if (value === text) return { value, caret };
  let left = compact(text.slice(0, caret)).length;
  let next = 0;
  while (left && next < value.length) {
    if (value[next] !== " ") left--;
    next++;
  }
  return { value, caret: next };
}
