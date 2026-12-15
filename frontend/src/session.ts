import {openWire,type Notice,type Command} from "./wire";
import { Inbox, retryDelay, type Frame, type TraceEvent } from "./protocol";

function connectWire(url:string, notify:(event:Notice)=>void){
  if(typeof Worker==="undefined")return openWire(url,notify);
  const worker=new Worker(new URL("./socket.worker.ts",import.meta.url));
  worker.onmessage=({data}:MessageEvent<Notice>)=>{
    if(data.kind==="close")worker.terminate();
    notify(data);
  };
  worker.onerror=()=>{
    worker.terminate();
    notify({kind:"close",reason:"worker error"});
  };
  worker.postMessage(url);
  return (message:Command)=>{
    if(message.type==="close")worker.terminate();
    else worker.postMessage(message);
  };
}

type Snapshot = Extract<Frame,{type:"CONTEXT_SNAPSHOT"}>;
export type Part =
  | {kind:"text";seq:number;end:number;text:string;stream:string}
  | {kind:"tool";seq:number;id:string;name:string;args:object;result?:object;resultSeq?:number}
  | {kind:"error";seq:number;text:string};
export type Turn = {id:number;prompt:string;parts:Part[];events:TraceEvent[];snapshots:Snapshot[];seq:number;done:boolean};
function empty(id=0,prompt=""):Turn {
  return {id,prompt,parts:[],events:[],snapshots:[],seq:0,done:!prompt};
}
export function reduceFrame(turn:Turn, f:Frame, at:number):Turn {
  const events:TraceEvent[] = [...turn.events,{...f,at}];
  let {parts,snapshots,done} = turn;
  const last = parts.at(-1);
  switch (f.type) {
    case "TOKEN":
      parts = last?.kind==="text" && last.stream===f.stream_id
        ? [...parts.slice(0,-1),{...last,end:f.seq,text:last.text+f.text}]
        : [...parts,{kind:"text",seq:f.seq,end:f.seq,text:f.text,stream:f.stream_id}];
      break;
    case "TOOL_CALL":
      parts = [...parts,{kind:"tool",seq:f.seq,id:f.call_id,name:f.tool_name,args:f.args}];
      break;
    case "TOOL_RESULT":
      parts = parts.map(p=>p.kind==="tool" && p.id===f.call_id ? {...p,result:f.result,resultSeq:f.seq}:p);
      break;
    case "CONTEXT_SNAPSHOT": snapshots=[...snapshots,f]; break;
    case "PING": events.push({type:"PONG",seq:f.seq,echo:f.challenge,at}); break;
    case "STREAM_END": done=true; break;
    case "ERROR": parts=[...parts,{kind:"error",seq:f.seq,text:f.code+" · "+f.message}]; break;
  }
  return {...turn,events,parts,snapshots,done,seq:f.seq};
}

type View = {
  status:string;turn:Turn;past:Turn[];interrupted:boolean;
  duplicates:number;reordered:number;invalid:number;recoveries:number;
};
export class Session {
  private view:View={status:"Connecting",turn:empty(),past:[],interrupted:false,
    duplicates:0,reordered:0,invalid:0,recoveries:0};
  private listeners=new Set<()=>void>();
  private socket?:(message:Command)=>void;
  private online=false;
  private url="";
  private inbox=new Inbox();
  private acks=new Map<string,{seq:number;timer?:number;sent?:number;checking?:boolean}>();
  private lastProbe = -Infinity;
  private retry=0;
  private timer=0;
  private watchdog=0;
  private stable=0;
  read=()=>this.view;
  subscribe=(fn:()=>void)=>{
    this.listeners.add(fn);
    return ()=>{this.listeners.delete(fn)};
  };
  private update(change:Partial<View>){
    this.view={...this.view,...change};
    this.listeners.forEach(fn=>fn());
  }
  private send(message:Command){
    if(!this.online || !this.socket)return false;
    this.socket(message);
    return true;
  }
  private resume(){
    this.send({type:"RESUME",last_seq:this.inbox.committed});
  }
  start=()=>{
    const port=new URLSearchParams(location.search).get("port")==="4748"?4748:4747;
    const connect=(recover:boolean)=>{
      this.url="ws://localhost:"+port+"/ws";
      const ws=this.socket=connectWire(this.url,e=>{
        if(ws!==this.socket)return;
        if(e.kind==="close"){
          this.online=false;
          this.socket=undefined;
          clearTimeout(this.stable);
          clearTimeout(this.watchdog);
          this.clearAcks();
          const replaced=e.reason==="replaced";
          this.update({status:replaced?"Session opened elsewhere":"Reconnecting",
            interrupted:!this.view.turn.done});
          if(!replaced)this.timer=window.setTimeout(()=>connect(true),retryDelay(this.retry++));
          return;
        }
        if(e.kind==="open"){
          this.online=true;
          if(recover){
            this.resume();
            this.update({recoveries:this.view.recoveries+1});
          }
          this.stable=window.setTimeout(()=>{this.retry=0},3000);
          this.update({status:"Connected"});
          return;
        }
        const f=e.frame;
        if(!f){this.update({invalid:this.view.invalid+1});return;}
        if(this.inbox.has(f.seq)){
          if(f.type==="TOOL_CALL")this.confirmDelivery(f.call_id,f.seq);
          this.update({duplicates:this.view.duplicates+1});
          return;
        }
        // Replacement connections replay history after the server clears its waiters.
        if(f.type==="TOOL_CALL" && !this.view.interrupted && !this.acks.has(f.call_id)){
          const ack:{seq:number;timer?:number}={seq:f.seq};
          this.acks.set(f.call_id,ack);
          if(e.received-this.lastProbe<300){
            // History may precede waiter registration. Reserve 400ms for scheduling and send.
            ack.timer=window.setTimeout(()=>{
              ack.timer=undefined;
              this.flush();
            },Math.max(0,e.received+1600-Date.now()));
          }
          if(f.seq>this.inbox.applied+1)this.resume();
        }
        if(f.type==="TOOL_RESULT")this.cancelAck(f.call_id);
        const reordered=this.view.reordered+Number(f.seq!==this.inbox.applied+1);
        let turn=this.view.turn;
        for(const event of this.inbox.push(f)){
          if(event.type==="TOOL_RESULT")this.cancelAck(event.call_id);
          turn=reduceFrame(turn,event,Date.now());
        }
        this.update({turn,reordered});
        if(f.type!=="PING")this.watch();
      });
    };
    connect(false);
    return ()=>{
      clearTimeout(this.timer);
      clearTimeout(this.stable);
      clearTimeout(this.watchdog);
      const socket=this.socket;
      this.socket=undefined;
      this.online=false;
      this.clearAcks();
      socket?.({type:"close"});
    };
  };
  // A shuffled call or terminal frame can be held indefinitely by the mock.
  // Read history once on silence without replacing the active socket.
  private watch(){
    clearTimeout(this.watchdog);
    if(!this.view.turn.done && !this.view.interrupted)
      this.watchdog=window.setTimeout(()=>{
        this.lastProbe=Date.now();
        this.resume();
      },2800);
  }
  private cancelAck(id:string){
    clearTimeout(this.acks.get(id)?.timer);
    this.acks.delete(id);
  }
  private clearAcks(){
    for(const id of this.acks.keys())this.cancelAck(id);
    this.lastProbe=-Infinity;
  }
  // A delayed original can follow an explicitly rejected history ACK.
  private async confirmDelivery(call_id:string,seq:number){
    const ack=this.acks.get(call_id);
    if(!ack || ack.seq!==seq || ack.sent===undefined || ack.checking ||
       Date.now()-ack.sent<100)return;
    ack.checking=true;
    try{
      const url=new URL(this.url);
      url.protocol="http:";
      url.pathname="/log";
      const response=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(1200)});
      const log:unknown=await response.json();
      if(!Array.isArray(log))return;
      const entry=log.findLast((item:unknown)=>typeof item==="object" && item!==null &&
        "type" in item && item.type==="TOOL_ACK" && "data" in item &&
        typeof item.data==="object" && item.data!==null &&
        "call_id" in item.data && item.data.call_id===call_id);
      if(entry?.verdict==="unexpected" && this.acks.get(call_id)===ack)
        this.send({type:"TOOL_ACK",call_id});
    }catch{
      // Diagnostic endpoint unavailable. Never retry a possibly accepted ACK.
    }
  }
  ask=(prompt:string)=>{
    if(!prompt.trim() || !this.send({type:"USER_MESSAGE",content:prompt}))return false;
    const {turn,past}=this.view;
    this.inbox=new Inbox();
    this.clearAcks();
    this.update({past:turn.prompt?[...past,turn]:past,turn:empty(turn.id+1,prompt),interrupted:false});
    this.watch();
    return true;
  };
  commit=(turn:Turn)=>{
    if(turn.id!==this.view.turn.id)return;
    this.inbox.commit(turn.seq);
    this.flush();
  };
  private flush(){
    for(const [call_id,ack] of this.acks){
      if(ack.timer===undefined && ack.sent===undefined && ack.seq<=this.inbox.committed &&
         this.send({type:"TOOL_ACK",call_id}))ack.sent=Date.now();
    }
  }
}

