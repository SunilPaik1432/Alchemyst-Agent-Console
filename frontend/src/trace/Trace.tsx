import { memo, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Activity, ChevronRight, Database, MessageSquareText, Search, Wrench, CircleCheck, TriangleAlert } from "lucide-react";
import type { TraceEvent } from "../protocol";
import { contains, groupEvents, matches, type Row } from "./rows";
import css from "./trace.module.css";

const icons = {
  TOKEN: MessageSquareText,
  TOOL_CALL: Wrench,
  TOOL_RESULT: Wrench,
  CONTEXT_SNAPSHOT: Database,
  PING: Activity,
  PONG: Activity,
  STREAM_END: CircleCheck,
  ERROR: TriangleAlert,
};

function caption(row: Row) {
  const e = row.first;
  switch (e.type) {
    case "TOKEN": return `Streamed ${row.count} token${row.count === 1 ? "" : "s"} (${(row.duration/1000).toFixed(1)}s)`;
    case "PING": return e.challenge || "Empty challenge";
    case "PONG": return e.echo || "Empty echo";
    case "TOOL_CALL": return e.tool_name + " · " + e.call_id;
    case "TOOL_RESULT": return "↳ " + e.call_id;
    case "CONTEXT_SNAPSHOT": return e.context_id;
    case "ERROR": return e.code + " · " + e.message;
    case "STREAM_END": return e.stream_id;
  }
}

type Props = { events: TraceEvent[]; selected?: number; onSelect: (seq: number) => void };

const Entry = memo(function Entry({ row, active, open }: {
  row: Row; active: boolean; open: boolean;
}) {
  const e = row.first;
  const Icon = icons[e.type];
  return <>
    <button type="button" className={css.entry} data-type={e.type} data-seq={e.seq}
      aria-current={active} aria-expanded={open}>
      <Icon size={15} aria-hidden/>
      <span>
        <small>{e.type} <b>#{e.seq}{row.count > 1 && "–" + row.end}</b></small>
        <strong>{caption(row)}</strong>
      </span>
      <ChevronRight size={14} aria-hidden/>
    </button>
    {open && <pre tabIndex={0} className={css.details}>{e.type === "TOKEN" ? row.text :
      e.type === "CONTEXT_SNAPSHOT" ? `${Object.keys(e.data).length} root keys · Open Context to inspect` :
      JSON.stringify(e, null, 2)}</pre>}
  </>;
});

export default function Trace({ events, selected, onSelect }: Props) {
  "use no memo"; // The virtualizer exposes a mutable instance with live measurements.
  const [index, setIndex] = useState(() => groupEvents(events));
  if (index.events !== events) setIndex(groupEvents(events, index));
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim());
  const [expanded, setExpanded] = useState("");
  const [focused, setFocused] = useState(selected);
  if (focused !== selected) {
    setFocused(selected);
    if (selected !== undefined && !index.rows.some(r => contains(r, selected) && matches(r, type, query))) {
      setType("");
      setSearch("");
    }
  }
  const rows = useMemo(() => type || query ?
    index.rows.filter(r => matches(r, type, query)) : index.rows, [type, query, index.rows]);
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  // eslint-disable-next-line react-hooks/incompatible-library -- compiler opted out above. Only primitive coordinates reach the DOM.
  const virtual = useVirtualizer({
    count: rows.length, getScrollElement: () => list.current,
    estimateSize: () => 65, getItemKey: i => rows[i].key, overscan: 6,
  });
  const target = selected === undefined ? -1 : rows.findIndex(r => contains(r, selected));
  useLayoutEffect(() => {
    if (target >= 0) {
      follow.current = false;
      virtual.scrollToIndex(target, { align: "auto" });
      // Recheck after the expanded detail block has been measured.
      const frame = requestAnimationFrame(() => virtual.scrollToIndex(target, { align: "auto" }));
      return () => cancelAnimationFrame(frame);
    }
  }, [target, selected, expanded, virtual]);
  useLayoutEffect(() => {
    if (follow.current && rows.length) virtual.scrollToIndex(rows.length - 1, { align: "end" });
  }, [rows.length, virtual]);

  return <div className={css.root}>
    <div className={css.filters}>
      <label><Search size={15} aria-hidden/><input type="search" aria-label="Search trace"
        placeholder="Search trace" value={search} onChange={e => setSearch(e.target.value)}/></label>
      <select aria-label="Event type" value={type} onChange={e => setType(e.target.value)}>
        <option value="">All events</option>
        {Object.keys(icons).map(name => <option key={name}>{name}</option>)}
      </select>
    </div>
    <div className={css.list} ref={list} data-testid="trace-list" onScroll={e => {
      const el = e.currentTarget;
      follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 12;
    }}>
      {!rows.length && <p>{events.length ? "No matching events" : "Waiting for events"}</p>}
      <div style={{ position: "relative", height: virtual.getTotalSize() }}>
        {virtual.getVirtualItems().map(item => {
          const row = rows[item.index];
          return <div key={row.key} data-index={item.index} ref={virtual.measureElement}
            style={{ position: "absolute", top: 0, width: "100%", transform: `translateY(${item.start}px)` }}
            onClick={e => {
              if (!(e.target instanceof Element && e.target.closest("button"))) return;
              setExpanded(expanded === row.key ? "" : row.key);
              onSelect(row.first.seq);
            }}>
            <Entry row={row} active={contains(row, selected)} open={expanded === row.key}/>
          </div>;
        })}
      </div>
    </div>
  </div>;
}
