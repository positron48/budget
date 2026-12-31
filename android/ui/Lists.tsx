import { useImperativeHandle, useRef, useState, type Ref } from "react";
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Gift,
  House,
  ListChecks,
  ListPlus,
  Pencil,
  Plane,
  Plus,
  RotateCcw,
  ShoppingBasket,
  Trash2,
  BriefcaseBusiness,
  Heart,
} from "lucide-react";
import { Note, Sheet } from "./common";
import { usePhoneRecord } from "./phone";
import {
  changeEntry,
  emptyTrash,
  isLists,
  lines,
  sections,
  tasksFrom,
  trash,
  type Change,
  type Target,
  type Task,
  type TaskList,
} from "./tasks";
import "./lists.css";

function listArt(name: string) {
  if (/куп|продукт|магазин|рынок|супермаркет/i.test(name))
    return ShoppingBasket;
  if (/отпуск|поезд|путеш|чемодан|море/i.test(name)) return Plane;
  if (/подар|рождени|праздник/i.test(name)) return Gift;
  if (/дом|убор|ремонт|квартир/i.test(name)) return House;
  if (/работ|офис|проект/i.test(name)) return BriefcaseBusiness;
  return ListChecks;
}

function ListCard({
  list,
  open,
  edit,
}: {
  list: TaskList;
  open: () => void;
  edit: () => void;
}) {
  const { done, total } = sections(list);
  const Icon = listArt(list.title);
  const complete = total > 0 && total === done.length;
  return (
    <div className="listCard">
      <button className="listOpen" onClick={open} aria-label={list.title}>
        <span className="listStamp">{complete ? <Check /> : <Icon />}</span>
        <span className="listLabel">
          <b>{list.title}</b>
          <small>
            {complete
              ? "Всё готово"
              : total
                ? done.length + " из " + total
                : "Пока пусто"}
          </small>
        </span>
        <ChevronRight size={17} />
      </button>
      <button
        className="listMore"
        onClick={edit}
        aria-label={"Изменить список " + list.title}
      >
        <Ellipsis size={21} />
      </button>
    </div>
  );
}

function RestingCat() {
  const [purr, stroke] = useState(0);
  return (
    <button
      type="button"
      className="allDone"
      aria-label="Погладить спящего кота"
      onClick={() => stroke((n) => n + 1)}
    >
      <span>
        <b>Всё готово!</b>
        <small aria-live="polite">
          {
            [
              "Время отдохнуть",
              "Мур… Я тебе место согрел",
              "Пять минут полежим?",
              "Ладно, ещё пять…",
            ][purr ? 1 + ((purr - 1) % 3) : 0]
          }
        </small>
      </span>
      <svg
        viewBox="0 0 94 58"
        width="90"
        height="56"
        aria-hidden
        fill="#ffb365"
        stroke="#814526"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <ellipse
          cx="49"
          cy="50"
          rx="41"
          ry="5"
          stroke="none"
          fill="#e9b38e"
          opacity=".42"
        />
        <g className="snooze">
          <path d="M37 34Q45 11 67 19T85 45L33 47Z" />
          <path
            d="M57 19l-1 7m10-6-2 7m11-3-4 6"
            stroke="#d47132"
            strokeWidth="4"
          />
          <path d="M13 44Q4 38 12 26L14 12Q15 9 25 19Q33 17 38 20L48 14Q51 13 48 29Q54 45 38 48L20 48Z" />
          <path d="M26 21l1 5m6-5v4" stroke="#d47132" />
          <path d="M17 33q4 5 8 0m8 0q4 5 8 0m-14 5 2 1 2-1" fill="none" />
          <path
            d="M12 43c6-6 14-1 12 5h-13Zm19 5c0-7 12-10 14 0Z"
            fill="#fff5df"
          />
        </g>
        <path d="M85 35Q95 53 49 49C41 49 41 39 51 39Q75 43 78 35" />
        <g className="catDream" fill="none" stroke="#99734c" strokeWidth="2">
          <path d="M58 10h5l-5 5h5m5-12h7l-7 7h7" />
        </g>
      </svg>
      {!!purr && (
        <Heart
          key={purr}
          className="dreamHeart"
          size={18}
          fill="currentColor"
        />
      )}
    </button>
  );
}

type Edit =
  | { kind: "create" }
  | { kind: "edit" | "purge"; target: Target; title: string }
  | { kind: "empty" };

function editorTitle(edit: Edit) {
  switch (edit.kind) {
    case "create":
      return "Новый список";
    case "edit":
      return edit.target.taskId ? "Изменить пункт" : "Изменить список";
    case "empty":
      return "Очистить корзину?";
    case "purge":
      return "Удалить навсегда?";
  }
}

export type ListsHandle = { back: () => void };
export function Lists({
  storageKey,
  close,
  ref,
}: {
  storageKey: string;
  close: () => void;
  ref: Ref<ListsHandle>;
}) {
  const { value, save, error } = usePhoneRecord<TaskList[]>(
    storageKey,
    [],
    isLists,
  );
  const lists = value ?? [];
  const [page, go] = useState("home");
  const [edit, show] = useState<Edit>();
  const [name, rename] = useState("");
  const [draft, write] = useState("");
  const [folded, fold] = useState(false);
  const [undo, setUndo] = useState<Target>();
  const composer = useRef<HTMLTextAreaElement>(null);
  const lastActive = useRef<HTMLDivElement>(null);
  const list = lists.find((l) => l.id === page && !l.trashed);
  const visible = lists.filter((l) => !l.trashed);
  const bin = trash(lists);
  const inTrash = page === "trash";
  function navigate(next: string) {
    go(next);
    show(undefined);
    fold(false);
    write("");
    setUndo(undefined);
  }
  function back() {
    if (edit) show(undefined);
    else if (page !== "home") navigate("home");
    else close();
  }
  useImperativeHandle(ref, () => ({ back }));
  function editor(next: Edit) {
    rename(next.kind === "edit" ? next.title : "");
    show(next);
    setUndo(undefined);
  }
  function commit(action: Change, target: Target) {
    if (!save(changeEntry(lists, target, action))) return false;
    show(undefined);
    setUndo(undefined);
    return true;
  }
  function discard(target: Target) {
    if (commit({ trashed: true }, target)) {
      if (!target.taskId) navigate("home");
      setUndo(target);
    }
  }
  function submitEdit() {
    if (!edit || !name.trim()) return;
    if (edit.kind === "create") {
      const id = crypto.randomUUID();
      if (save([{ id, title: name.trim(), tasks: [] }, ...lists])) {
        navigate(id);
        requestAnimationFrame(() => composer.current?.focus());
      }
    } else if (edit.kind === "edit")
      commit({ title: name.trim() }, edit.target);
  }
  function append() {
    const items = tasksFrom(draft);
    if (!list || !items.length) return;
    const updated = { ...list, tasks: [...list.tasks, ...items] };
    if (!save(lists.map((other) => (other === list ? updated : other)))) return;
    write("");
    setUndo(undefined);
    composer.current?.focus();
    requestAnimationFrame(() =>
      lastActive.current?.scrollIntoView({ block: "nearest" }),
    );
  }
  const title = list?.title ?? (inTrash ? "Корзина" : "Списки");
  if (value === null)
    return (
      <Sheet title="Списки" close={close}>
        <Note>{error}</Note>
      </Sheet>
    );
  if (edit)
    return (
      <Sheet
        title={editorTitle(edit)}
        className="listsSheet listsEdit"
        back={back}
        close={back}
      >
        <Note>{error}</Note>
        {edit.kind === "create" || edit.kind === "edit" ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              submitEdit();
            }}
          >
            <input
              aria-label="Название"
              placeholder={
                edit.kind === "create"
                  ? "Например, покупки на неделю"
                  : "Название"
              }
              autoFocus
              value={name}
              onChange={(e) => rename(e.target.value)}
              enterKeyHint="done"
            />
            <button className="primary" disabled={!name.trim()}>
              {edit.kind === "create" ? "Создать список" : "Сохранить"}
            </button>
            {edit.kind === "edit" && (
              <button
                type="button"
                className="red listDelete"
                onClick={() => discard(edit.target)}
              >
                <Trash2 size={18} />В корзину
              </button>
            )}
          </form>
        ) : (
          <div className="stack">
            <p>
              {edit.kind === "empty"
                ? "Все списки и пункты из корзины исчезнут навсегда."
                : edit.target.taskId
                  ? "Восстановить пункт «" + edit.title + "» будет нельзя."
                  : "Восстановить список «" +
                    edit.title +
                    "» и его пункты будет нельзя."}
            </p>
            <button
              className="primary danger"
              onClick={() => {
                if (edit.kind === "purge") commit("purge", edit.target);
                else if (save(emptyTrash(lists))) show(undefined);
              }}
            >
              {edit.kind === "empty" ? "Очистить корзину" : "Удалить навсегда"}
            </button>
            <button className="soft" onClick={back}>
              Отмена
            </button>
          </div>
        )}
      </Sheet>
    );

  const actions = list ? (
    <button
      aria-label="Изменить список"
      onClick={() =>
        editor({
          kind: "edit",
          target: { listId: list.id },
          title: list.title,
        })
      }
    >
      <Pencil size={18} />
    </button>
  ) : !inTrash ? (
    <button
      className="binLink"
      aria-label="Корзина"
      onClick={() => navigate("trash")}
    >
      <Trash2 size={20} />
      {!!bin.length && <i />}
    </button>
  ) : null;
  const { active, done, total } = list
    ? sections(list)
    : { active: [], done: [], total: 0 };
  function renderTask(task: Task) {
    const target = { listId: page, taskId: task.id };
    return (
      <div key={task.id} className="taskRow">
        <button
          className="taskCheck"
          type="button"
          role="checkbox"
          aria-checked={task.done}
          onClick={() => {
            if (commit("toggle", target) && !task.done) fold(false);
          }}
        >
          <span>{task.done && <Check size={16} strokeWidth={3} />}</span>
          {task.title}
        </button>
        <button
          className="listMore"
          aria-label={"Изменить пункт " + task.title}
          onClick={() => editor({ kind: "edit", target, title: task.title })}
        >
          <Ellipsis size={20} />
        </button>
      </div>
    );
  }
  const pending = lines(draft).length;
  return (
    <Sheet
      title={title}
      className="listsSheet"
      back={page !== "home" ? back : undefined}
      close={close}
      actions={actions}
    >
      <Note>{error}</Note>
      {list && (
        <div className="listProgress">
          <div className="row">
            <span>Выполнено</span>
            <b>
              {done.length} из {total}
            </b>
          </div>
          <progress
            value={done.length}
            max={total || 1}
            aria-label="Выполнено"
          />
        </div>
      )}
      <div className="listBody" key={page}>
        {list ? (
          <>
            {!total ? (
              <div className="listEmpty">
                <ListPlus />
                <h3>С чего начнём?</h3>
                <p>Добавляй по одному или вставь сразу несколько строк.</p>
              </div>
            ) : !active.length ? (
              <RestingCat />
            ) : null}
            {active.map(renderTask)}
            <div ref={lastActive} />
            {!!done.length && (
              <>
                <button
                  type="button"
                  className="foldDone"
                  aria-expanded={!folded}
                  onClick={() => fold(!folded)}
                >
                  <ChevronDown size={18} />
                  Выполненные · {done.length}
                </button>
                {!folded && done.map(renderTask)}
              </>
            )}
          </>
        ) : inTrash ? (
          <>
            {!bin.length ? (
              <div className="listEmpty">
                <Trash2 />
                <h3>Корзина пуста</h3>
              </div>
            ) : (
              bin.map(({ title, target, parent }) => (
                <div className="binItem" key={target.taskId || target.listId}>
                  <span className="listLabel">
                    <b>{title}</b>
                    <small>
                      {parent
                        ? "Пункт · " + parent
                        : "Список со всеми пунктами"}
                    </small>
                  </span>
                  <button
                    aria-label={"Восстановить " + title}
                    onClick={() => commit({ trashed: false }, target)}
                  >
                    <RotateCcw size={20} />
                  </button>
                  <button
                    className="red"
                    aria-label={"Удалить навсегда " + title}
                    onClick={() => editor({ kind: "purge", target, title })}
                  >
                    <Trash2 size={19} />
                  </button>
                </div>
              ))
            )}
          </>
        ) : (
          <>
            {!visible.length ? (
              <div className="listEmpty">
                <ListChecks />
                <h3>Здесь будут твои списки</h3>
                <p>Покупки, планы на выходные или вещи в поездку</p>
              </div>
            ) : (
              visible.map((item) => (
                <ListCard
                  key={item.id}
                  list={item}
                  open={() => navigate(item.id)}
                  edit={() =>
                    editor({
                      kind: "edit",
                      target: { listId: item.id },
                      title: item.title,
                    })
                  }
                />
              ))
            )}
          </>
        )}
      </div>
      {undo && (
        <div role="status" className="listUndo">
          В корзине
          <button onClick={() => commit({ trashed: false }, undo)}>
            Вернуть
          </button>
        </div>
      )}
      {list ? (
        <form
          className="addTask"
          onSubmit={(e) => {
            e.preventDefault();
            append();
          }}
        >
          <textarea
            ref={composer}
            rows={Math.min(4, draft.split("\n").length)}
            aria-label="Новый пункт"
            placeholder="Добавить пункт"
            enterKeyHint="done"
            value={draft}
            onChange={(e) => {
              if (
                (e.nativeEvent as InputEvent).inputType === "insertLineBreak" &&
                e.target.value === draft + "\n"
              ) {
                append();
                return;
              }
              write(e.target.value);
            }}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                append();
              }
            }}
          />
          <button
            aria-label="Добавить пункт"
            disabled={!pending}
            onMouseDown={(e) => e.preventDefault()}
          >
            {pending > 1 ? "+" + pending : <ArrowUp size={22} />}
          </button>
        </form>
      ) : inTrash ? (
        !!bin.length && (
          <button
            className="listDelete red"
            onClick={() => editor({ kind: "empty" })}
          >
            Очистить корзину
          </button>
        )
      ) : (
        <>
          <button
            className="primary"
            onClick={() => editor({ kind: "create" })}
          >
            <Plus size={19} />
            Новый список
          </button>
          <small className="deviceHint">Списки хранятся на этом телефоне</small>
        </>
      )}
    </Sheet>
  );
}
