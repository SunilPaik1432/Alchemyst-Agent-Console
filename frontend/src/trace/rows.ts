import type { TraceEvent } from "../protocol";

export type Row = {
  key: string;
  first: TraceEvent;
  end: number;
  count: number;
  duration: number;
  text: string;
};

type Index = { events: TraceEvent[]; rows: Row[] };

// Each update copies row references and replaces only the open token group.
// The event reducer appends immutable records and starts a fresh array per turn.
export function groupEvents(events: TraceEvent[], previous?: Index): Index {
  const append = previous && previous.events.length <= events.length &&
    previous.events[0] === events[0] &&
    previous.events.at(-1) === events[previous.events.length - 1];
  const rows = append ? previous.rows.slice() : [];
  for (let i = append ? previous.events.length : 0; i < events.length; i++) {
    const event = events[i];
    const last = rows.at(-1);
    if (event.type === "TOKEN" && last?.first.type === "TOKEN" &&
        event.stream_id === last.first.stream_id && event.seq === last.end + 1) {
      rows[rows.length - 1] = {
        ...last, count: last.count + 1, end: event.seq,
        duration: Math.max(last.duration, event.at - last.first.at),
        text: last.text + event.text,
      };
    } else {
      rows.push({
        key: event.type + event.seq, first: event, end: event.seq,
        count: 1, duration: 0, text: event.type === "TOKEN" ? event.text : "",
      });
    }
  }
  return { events, rows };
}

// Keep large snapshots opaque until the first actual search.
const searchable = new WeakMap<Row, string>();
export function matches(row: Row, type: string, query: string) {
  if (type && type !== row.first.type) return false;
  if (!query) return true;
  let content = searchable.get(row);
  if (!content) {
    content = (JSON.stringify(row.first) + " " + row.text).toLowerCase();
    searchable.set(row, content);
  }
  return content.includes(query.toLowerCase());
}

export function contains(row: Row, seq?: number) {
  return seq !== undefined && row.first.seq <= seq && seq <= row.end;
}
