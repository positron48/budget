type Entry = { id: string; title: string; trashed?: boolean };
export type Task = Entry & { done: boolean };
export type TaskList = Entry & { tasks: Task[] };
export type Target = { listId: string; taskId?: string };

function entry(v: unknown): v is Entry {
  return (
    !!v &&
    typeof v === "object" &&
    "id" in v &&
    typeof v.id === "string" &&
    !!v.id &&
    "title" in v &&
    typeof v.title === "string" &&
    (!("trashed" in v) || typeof v.trashed === "boolean")
  );
}
export function isLists(value: unknown): value is TaskList[] {
  return (
    Array.isArray(value) &&
    value.every(
      (list) =>
        entry(list) &&
        "tasks" in list &&
        Array.isArray(list.tasks) &&
        list.tasks.every(
          (task) =>
            entry(task) && "done" in task && typeof task.done === "boolean",
        ),
    )
  );
}

export const lines = (text: string) =>
  text
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
export const tasksFrom = (text: string): Task[] =>
  lines(text).map((title) => ({ id: crypto.randomUUID(), title, done: false }));
export function sections(list: TaskList) {
  const active: Task[] = [],
    done: Task[] = [];
  for (const task of list.tasks) {
    if (!task.trashed) (task.done ? done : active).push(task);
  }
  return { active, done, total: active.length + done.length };
}

// A trashed list owns all its tasks until restored or permanently deleted.
export function trash(lists: TaskList[]) {
  const rows: { target: Target; title: string; parent?: string }[] = [];
  for (const list of lists) {
    const listId = list.id;
    if (list.trashed) rows.push({ target: { listId }, title: list.title });
    else
      for (const task of list.tasks) {
        if (task.trashed)
          rows.push({
            target: { listId, taskId: task.id },
            title: task.title,
            parent: list.title,
          });
      }
  }
  return rows;
}
export type Change =
  | { title: string }
  | { trashed: boolean }
  | "toggle"
  | "purge";
export function changeEntry(
  lists: TaskList[],
  { listId, taskId }: Target,
  change: Change,
): TaskList[] {
  return lists
    .filter(
      (list) =>
        !(list.id === listId && !taskId && change === "purge" && list.trashed),
    )
    .map((list) => {
      if (list.id !== listId) return list;
      if (!taskId)
        return typeof change === "object" ? { ...list, ...change } : list;
      const tasks = list.tasks
        .filter(
          (task) => !(task.id === taskId && change === "purge" && task.trashed),
        )
        .map((task) => {
          if (task.id !== taskId || change === "purge") return task;
          return change === "toggle"
            ? { ...task, done: !task.done }
            : { ...task, ...change };
        });
      return { ...list, tasks };
    });
}
export function emptyTrash(lists: TaskList[]) {
  return lists
    .filter((list) => !list.trashed)
    .map((list) => ({
      ...list,
      tasks: list.tasks.filter((task) => !task.trashed),
    }));
}
