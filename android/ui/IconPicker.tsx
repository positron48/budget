import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Badge, CategoryBadge, Sheet } from "./common";
import { findIcons, iconGroups } from "./iconCatalog";
import { type Kind } from "./model";

type Props = {
  name: string;
  type: Kind;
  selected: string;
  choose: (code: string) => void;
  back: () => void;
};

export function IconPicker({ name, type, selected, choose, back }: Props) {
  const [query, search] = useState("");
  const [group, filter] = useState("");
  const results = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const groups = findIcons(query, group);

  useEffect(() => {
    // Reopen the catalogue at the saved icon even when it is in a later group.
    results.current
      ?.querySelector('.pickIcons button[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, []);

  function reset() {
    search("");
    filter("");
    results.current?.scrollTo(0, 0);
  }
  return (
    <Sheet title="Выбор значка" close={back} className="iconPicker">
      <div className="iconFilters">
        <label className="iconSearch">
          <Search size={18} />
          <input
            ref={input}
            type="search"
            aria-label="Найти значок"
            placeholder="Найти значок"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              results.current?.scrollTo(0, 0);
            }}
          />
          {query && (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={() => {
                search("");
                results.current?.scrollTo(0, 0);
                input.current?.focus();
              }}
            >
              <X size={17} />
            </button>
          )}
        </label>
        <label className="iconFilter">
          <select
            aria-label="Группа значков"
            value={group}
            onChange={(e) => {
              filter(e.target.value);
              results.current?.scrollTo(0, 0);
            }}
          >
            <option value="">Все группы</option>
            {iconGroups.map((g) => (
              <option key={g.title}>{g.title}</option>
            ))}
          </select>
          <ChevronDown size={16} />
        </label>
      </div>
      <div ref={results} className="iconResults">
        {!query && !group && (
          <button
            type="button"
            className="autoIcon"
            aria-pressed={!selected}
            onClick={() => choose("")}
          >
            <CategoryBadge name={name} type={type} />
            Автоматически по названию
            {!selected && <Check size={18} />}
          </button>
        )}
        {groups.map((g) => (
          <section key={g.title} aria-label={g.title} className="iconGroup">
            <h3>
              {g.title}
              <small>{g.items.length}</small>
            </h3>
            <div className="pickIcons">
              {g.items.map(({ code, label }) => (
                <button
                  type="button"
                  key={code}
                  title={label}
                  aria-label={label}
                  aria-pressed={selected === code}
                  onClick={() => choose(code)}
                >
                  <Badge code={code} />
                  {selected === code && <Check size={16} strokeWidth={3} />}
                </button>
              ))}
            </div>
          </section>
        ))}
        {!groups.length && (
          <div className="empty">
            <Search />
            <h3>Значков не найдено</h3>
            <p>Попробуйте другое слово или группу.</p>
            <button type="button" className="soft" onClick={reset}>
              Показать все значки
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
