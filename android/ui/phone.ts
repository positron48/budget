import { useState } from "react";

// The native vault returns "" for an unused slot and null on a read failure.
// Never initialise over data that could not be decrypted or parsed.
export function readRecord<T>(
  key: string,
  empty: T,
  valid: (value: unknown) => value is T,
): T | null {
  try {
    const data = window.Pocket.readData(key);
    if (data === "") return empty;
    if (data === null) return null;
    const value: unknown = JSON.parse(data);
    return valid(value) ? value : null;
  } catch {
    return null;
  }
}

export function usePhoneRecord<T>(
  key: string,
  empty: T,
  valid: (value: unknown) => value is T,
) {
  const [value, set] = useState(() => readRecord(key, empty, valid));
  const [error, warn] = useState("");
  function save(next: T) {
    if (value === null) return false;
    try {
      if (window.Pocket.writeData(key, JSON.stringify(next))) {
        set(next);
        warn("");
        return true;
      }
    } catch {
      /* Leave the last successful state on screen. */
    }
    warn(
      "Не удалось сохранить на телефоне. Проверьте свободное место и попробуйте ещё раз.",
    );
    return false;
  }
  return {
    value,
    save,
    error:
      value === null
        ? "Не удалось прочитать данные на телефоне. Закройте окно и попробуйте ещё раз."
        : error,
  };
}
