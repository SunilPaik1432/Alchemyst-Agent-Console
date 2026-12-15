"use client";

import { memo, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Braces } from "lucide-react";
import { branch, children, type Change } from "./diff";
import styles from "./Inspector.module.css";

type Snapshot = { seq: number; context_id: string; data: Record<string, unknown> };
type Props = { snapshots: Snapshot[]; focusSeq?: number };
const pageSize = 40;

function Value({ value }: { value: unknown }) {
  const [offset, setOffset] = useState(0);
  if (branch(value)) return <span className={styles.count}>
    {Array.isArray(value) ? `[${value.length}]` : `{ ${Object.keys(value).length} }`}</span>;
  const size = 512;
  const long = typeof value === "string" && value.length > size;
  const visible = long ? value.slice(offset, offset + size) : value;
  return <span className={typeof value === "string" ? styles.string : styles.literal}>
    {JSON.stringify(visible)}
    {long && <span className={styles.controls}>
      <button disabled={!offset} onClick={() => setOffset(offset - size)}>Previous</button>
      {offset + 1}–{Math.min(value.length, offset + size)} / {value.length}
      <button disabled={offset + size >= value.length} onClick={() => setOffset(offset + size)}>Next</button>
    </span>}
  </span>;
}

type Pair = { previous: unknown; value: unknown; baseline: boolean };

function Entry({ name, change, previous, value, baseline }: Pair & { name: string; change: Change }) {
  const [open, setOpen] = useState(false);
  const expandable = branch(value) || branch(previous);
  const label = <>{name}<span className={styles.count}>: </span></>;
  return <li>
    <div className={styles.row} data-change={change}>
      {expandable ? <button aria-label={`${open ? "Collapse" : "Expand"} ${name}`}
        aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{label}
      </button> : <span className={styles.key}>{label}</span>}
      {change === "changed" && <><del><Value value={previous} /></del> → </>}
      <Value value={change === "removed" ? previous : value} />
      {change !== "same" && <small>{change}</small>}
    </div>
    {open && <Level previous={previous} value={value} baseline={baseline} />}
  </li>;
}

function Level({ previous, value, baseline }: Pair) {
  const [start, setStart] = useState(0);
  const list = useMemo(() => children(previous, value, baseline), [previous, value, baseline]);
  return <>
    {list.length > pageSize && <div className={styles.controls}>
      <button disabled={!start} onClick={() => setStart(start - pageSize)}>Previous keys</button>
      {start + 1}–{Math.min(start + pageSize, list.length)} / {list.length}
      <button disabled={start + pageSize >= list.length} onClick={() => setStart(start + pageSize)}>Next keys</button>
    </div>}
    <ul>{list.page(start, pageSize).map(({ key, ...row }) =>
      <Entry key={key} name={key} {...row} baseline={baseline} />)}</ul>
  </>;
}

function History({ snapshots, focusSeq }: Props) {
  const [pinned, setPinned] = useState(() => snapshots.findLast(s => s.seq === focusSeq));
  const latest = snapshots[snapshots.length - 1];
  if (!latest) return <div className={styles.empty}><Braces size={24} />
    <p>Context will appear with the first snapshot.</p></div>;
  const current = pinned && snapshots.includes(pinned) ? pinned : latest;
  const history = snapshots.filter(s => s.context_id === current.context_id);
  const index = history.indexOf(current);
  const previous = history[index - 1];
  return <section className={styles.panel} aria-label="Context inspector">
    <div className={styles.toolbar}>
      <div className={styles.controls}>
        <select aria-label="Context ID" value={current.context_id}
          onChange={e => setPinned(snapshots.findLast(s => s.context_id === e.target.value))}>
          {Array.from(new Set(snapshots.map(s => s.context_id)), id => <option key={id}>{id}</option>)}
        </select>
        <span>#{current.seq}</span>
        <button aria-pressed={!pinned} onClick={() => setPinned(undefined)}>Live</button>
      </div>
      <div className={styles.controls}>
        <button aria-label="Previous snapshot" disabled={!index} onClick={() => setPinned(previous)}><ChevronLeft size={15} /></button>
        <input aria-label="Snapshot history" type="range" min={0} max={history.length - 1}
          disabled={history.length < 2} value={index} onChange={e => setPinned(history[e.target.valueAsNumber])} />
        <button aria-label="Next snapshot" disabled={index + 1 === history.length}
          onClick={() => setPinned(history[index + 1])}><ChevronRight size={15} /></button>
        <span>{index + 1} / {history.length}</span>
      </div>
      {previous ? `Changes since #${previous.seq}` : "Initial snapshot"}
    </div>
    <div className={styles.tree} data-testid="context-tree" key={snapshots.indexOf(current)} tabIndex={0}>
      <Level previous={previous?.data} value={current.data} baseline={!previous} />
    </div>
  </section>;
}

export default memo(function Inspector(props: Props) {
  return <History key={props.focusSeq ?? "live"} {...props} />;
});
