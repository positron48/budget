import { afterEach, describe, expect, it, vi } from "vitest";
import {
  changeEntry,
  emptyTrash,
  isLists,
  sections,
  tasksFrom,
  trash,
  type TaskList,
} from "../ui/tasks";
import { namespace, userNamespace } from "../ui/offline";
import { readRecord } from "../ui/phone";

const shopping: TaskList = {
  id: "a",
  title: "Покупки",
  tasks: tasksFrom("Хлеб\nЧай\nРис"),
};
const trip: TaskList = { id: "b", title: "В дорогу", tasks: tasksFrom("Очки") };
const lists = [shopping, trip];
const target = { listId: shopping.id, taskId: shopping.tasks[1].id };
describe("task lists", () => {
  it("splits pasted lines without dropping duplicate tasks or sharing IDs", () => {
    const entries = tasksFrom("   Сыр   \r\n\r\nБатон\nСыр\n ");
    expect(entries.map((t) => t.title)).toEqual(["Сыр", "Батон", "Сыр"]);
    expect(new Set(entries.map((t) => t.id)).size).toBe(3);
    expect(tasksFrom("  \n")).toHaveLength(0);
  });
  it("moves only the checked item and restores its place when unchecked", () => {
    const checked = changeEntry(lists, target, "toggle");
    expect(checked[1]).toBe(trip);
    const { active, done, total } = sections(checked[0]);
    expect(total).toBe(3);
    expect(active.map((a) => a.title)).toEqual(["Хлеб", "Рис"]);
    expect(done.map((a) => a.title)).toEqual(["Чай"]);
    expect(changeEntry(checked, target, "toggle")).toEqual(lists);
  });
  it("keeps checkmarks and separate task deletions when restoring a list", () => {
    const checked = changeEntry(lists, target, "toggle");
    const withoutTea = changeEntry(checked, target, { trashed: true });
    expect(trash(withoutTea)).toEqual([
      { target, title: "Чай", parent: "Покупки" },
    ]);
    expect(sections(withoutTea[0]).total).toBe(2);
    const parent = { listId: shopping.id };
    const bin = changeEntry(withoutTea, parent, { trashed: true });
    expect(trash(bin)).toEqual([{ target: parent, title: "Покупки" }]);
    const restored = changeEntry(bin, parent, { trashed: false });
    expect(trash(restored)).toEqual(trash(withoutTea));
    expect(
      sections(changeEntry(restored, target, { trashed: false })[0]).done[0]
        .title,
    ).toBe("Чай");
  });
  it("renames by ID and only purges trashed data", () => {
    const renamed = changeEntry(lists, target, { title: "Кофе" });
    expect(renamed[0].tasks[1].title).toBe("Кофе");
    expect(changeEntry(renamed, target, "purge")).toEqual(renamed);
    expect(changeEntry(renamed, { listId: trip.id }, "purge")).toEqual(renamed);
    const deleted = changeEntry(renamed, target, { trashed: true });
    const bin = changeEntry(deleted, { listId: trip.id }, { trashed: true });
    expect(changeEntry(bin, target, "purge")[0].tasks).toHaveLength(2);
    expect(changeEntry(bin, { listId: trip.id }, "purge")).toEqual([
      deleted[0],
    ]);
    expect(emptyTrash(bin)).toEqual([
      { ...shopping, tasks: [shopping.tasks[0], shopping.tasks[2]] },
    ]);
  });
});
describe("private phone data", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("uses the same user for hearts and separate budgets for lists", () => {
    const jwt = (sub: string) =>
      "header." + btoa(JSON.stringify({ sub })) + ".";
    expect(userNamespace(jwt("a") + "one")).toBe(
      userNamespace(jwt("a") + "two"),
    );
    expect(userNamespace(jwt("a"))).not.toBe(userNamespace(jwt("b")));
    expect(namespace(jwt("a"), "A")).not.toBe(namespace(jwt("a"), "B"));
  });
  it("distinguishes an empty slot from inaccessible or malformed data", () => {
    const readData = vi.fn();
    vi.stubGlobal("window", { Pocket: { readData } });
    for (const failure of [
      null,
      "{",
      "null",
      "[{}]",
      '[{"id":"a","title":"B","tasks":[{}]}]',
    ]) {
      readData.mockReturnValue(failure);
      expect(readRecord("lists", [], isLists)).toBeNull();
    }
    readData.mockReturnValue("");
    expect(readRecord("lists", [], isLists)).toEqual([]);
    readData.mockReturnValue(JSON.stringify(lists));
    expect(readRecord("lists", [], isLists)).toEqual(lists);
  });
});
