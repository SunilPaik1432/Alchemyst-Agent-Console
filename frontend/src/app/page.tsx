"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Activity, ArrowUp, Boxes, Braces, CheckCircle2, Hexagon, PanelRight, Wrench } from "lucide-react";
import { Session, type Part, type Turn } from "../session";
import Trace from "../trace/Trace";
import Inspector from "../context/Inspector";

type PickEvent = (id:number,seq:number)=>void;
const Segment=memo(function Segment({part:p,active,id,pick}:{part:Part;active:boolean;id:number;pick:PickEvent}){
  const props={onClick:()=>pick(id,p.seq),"data-active":active};
  if(p.kind==="tool")return <button {...props} className="tool" data-call={p.id}>
    <span className="toolhead"><Wrench size={16}/>{p.name}
      <small>{p.result?<><CheckCircle2 size={14}/> Complete</>:"Waiting"}</small></span>
    <span className="payload">Arguments<code>{JSON.stringify(p.args,null,2)}</code></span>
    {p.result && <span className="payload">Result<code>{JSON.stringify(p.result,null,2)}</code></span>}
  </button>;
  return <button {...props} className={p.kind} data-token={p.kind==="text"?"":undefined}>{p.text}</button>;
});

const Response=memo(function Response({turn:t,pick,seq}:{turn:Turn;pick:PickEvent;seq?:number}){
  const chosen=t.parts.find(p=>p.seq===seq || (p.kind==="tool" && p.resultSeq===seq && seq!==undefined)
    || (p.kind==="text" && seq!==undefined && p.seq<=seq && p.end>=seq));
  return <article>
    <button className="prompt" onClick={()=>pick(t.id,1)}>{t.prompt}</button>
    <div className="byline" data-active={seq!==undefined&&!chosen}><Boxes size={19}/> Alchemyst
      <small>{!chosen && seq ? "Event #"+seq : "Agent"}</small></div>
    {t.parts.map(p=><Segment key={p.seq} id={t.id} part={p} active={chosen===p} pick={pick}/>)}
  </article>;
});

export default function Console(){
  const [session]=useState(()=>new Session());
  const v=useSyncExternalStore(session.subscribe,session.read,session.read);
  const {turn,status,past}=v;
  const [draft,setDraft]=useState("");
  const [panel,setPanel]=useState("Agent trace");
  const [selection,select]=useState<{id:number;seq:number}>();
  const inspected=past.find(t=>t.id===selection?.id)??turn;
  const log=useRef<HTMLDivElement>(null);
  const follow=useRef(true);
  useEffect(()=>session.start(),[session]);
  useLayoutEffect(()=>{
    session.commit(turn);
    const el=log.current;
    if(el && follow.current)el.scrollTop=el.scrollHeight;
  },[session,turn]);
  useLayoutEffect(()=>{
    if(selection)log.current?.querySelector('[data-active=true]')?.scrollIntoView({block:"nearest"});
  },[selection]);
  const pick=useCallback((id:number,seq:number)=>{
    select({id,seq});
    setPanel("Agent trace");
  },[]);
  const ready=status==="Connected" && (turn.done||v.interrupted);
  function submit(){
    if(ready && session.ask(draft.trim())){
      follow.current=true;
      select(undefined);
      setDraft("");
    }
  }
  return <>
    <header><span className="brand"><Hexagon size={23}/> Alchemyst</span><span className="title">Agent Console</span>
      <span data-status role="status" className={status==="Connected"?"online":""}>{status}</span>
      <button aria-label="Toggle inspector" aria-expanded={!!panel} onClick={()=>setPanel(panel?"":"Agent trace")}><PanelRight size={19}/></button>
    </header>
    <main>
      <section className="chat">
        <div className="log" ref={log} onScroll={e=>{
          const el=e.currentTarget;
          follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<48;
        }}>
          {!turn.prompt && <div className="welcome"><Boxes size={36}/><h1>What should we explore?</h1>
            <p>Ask the agent a question and inspect each step as it runs.</p>
            {["Summarize the Q3 report","Compare datasets","Explore the database schema"].map(q=>
              <button key={q} onClick={()=>setDraft(q)}>{q}</button>)}</div>}
          {[...past,turn].filter(t=>t.prompt).map(t=><Response key={t.id} turn={t} pick={pick} seq={selection?.id===t.id?selection.seq:undefined}/>)}
          {!turn.done && <div className="progress" role="status">{v.interrupted?
            "Connection interrupted · Showing recovered events. Send another prompt if the stream stops.":
            turn.parts.some(p=>p.kind==="tool"&&!p.result)?"Running tools…":"Streaming…"}</div>}
        </div>
        <form onSubmit={e=>{e.preventDefault();submit()}}>
          <textarea aria-label="Message" placeholder="Message Alchemyst…" rows={2} value={draft}
            onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{
              if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit();}
            }}/>
          <button aria-label="Send" disabled={!ready||!draft.trim()}><ArrowUp size={20}/></button>
        </form>
        <footer>Seq {turn.seq} · {v.reordered} out of order · {v.duplicates} duplicates · {v.recoveries} reconnects · {v.invalid} invalid</footer>
      </section>
      {panel && <aside>
        <nav>{["Agent trace","Context"].map((label,i)=><button key={label} aria-pressed={panel===label} onClick={()=>setPanel(label)}>
          {i?<Braces size={16}/>:<Activity size={16}/>}{label}</button>)}</nav>
        {inspected!==turn && <button className="return" onClick={()=>select(undefined)}>Turn {inspected.id} · Return to live</button>}
        {panel==="Agent trace"?<Trace key={inspected.id} events={inspected.events} selected={selection?.seq}
          onSelect={seq=>select({id:inspected.id,seq})}/>:
          <Inspector key={inspected.id} snapshots={inspected.snapshots} focusSeq={selection?.seq}/>}
      </aside>}
    </main>
  </>;
}
