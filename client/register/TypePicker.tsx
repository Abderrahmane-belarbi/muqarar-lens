import { useLayoutEffect, useRef, useState } from 'react';
import { searchKey, TYPE_OPTIONS } from '../../shared/decisionTypes.ts';

const choices = TYPE_OPTIONS.map((type) => ({ type, key: searchKey(type) }));

export default function TypePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (type: string) => void;
}) {
  // Keep the search draft separate so cancelling never changes an imported value.
  const [query, setQuery] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const open = query !== null;
  const key = searchKey(query ?? '').replace(/^ال/, '');
  const matches = choices.filter((item) => item.key.includes(key));
  const active = matches[index];
  function show() {
    if (open) return;
    setQuery('');
    setIndex(Math.max(0, TYPE_OPTIONS.indexOf(value)));
  }
  function choose(type: string) {
    onChange(type);
    setQuery(null);
  }
  useLayoutEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index, query]);

  return (
    <div className="type-picker">
      <label htmlFor="kind">نوع المقرر</label>
      <input
        id="kind"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-controls="kind-list"
        aria-expanded={open}
        aria-activedescendant={open && active ? 'kind-' + index : undefined}
        placeholder={open ? 'ابحث عن النوع…' : 'اختر النوع'}
        value={query ?? value}
        title={value}
        onFocus={show}
        onClick={show}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onBlur={() => setQuery(null)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) show();
            else if (matches.length)
              setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
          } else if (open && e.key === 'Enter') {
            e.preventDefault();
            if (active) choose(active.type);
          } else if (open && e.key === 'Escape') {
            e.preventDefault();
            setQuery(null);
          }
        }}
      />
      {open && (
        <ul id="kind-list" ref={list} role="listbox" aria-label="أنواع المقررات">
          {matches.map(({ type }, i) => (
            <li
              key={type}
              id={'kind-' + i}
              role="option"
              aria-selected={value === type}
              className={index === i ? 'active' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(type)}
            >
              {type}
            </li>
          ))}
          {!matches.length && <li role="status">لا توجد نتائج</li>}
        </ul>
      )}
    </div>
  );
}
