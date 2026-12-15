import { describe, expect, it } from "vitest";
import { Inbox, parse, retryDelay, type Frame } from "./protocol";
import { reduceFrame, Session } from "./session";

const token=(seq:number):Frame=>({type:"TOKEN",seq,text:String(seq),stream_id:"s"});
describe("ordered delivery",()=>{
  it.each([[],[1],[1,1,1],[4,3,2,1],[3,3,1,4,2,1],[1,2,4,3]].map(input=>({input})))("$input",({input})=>{
    const box=new Inbox();
    const frames=input.flatMap(seq=>box.push(token(seq)));
    expect(frames.map(f=>f.seq)).toEqual([...new Set(input)].sort((a,b)=>a-b));
    expect(box.committed).toBe(0);
  });
  it("limits resume to committed contiguous events",()=>{
    const box=new Inbox();
    box.push(token(2));
    box.commit(2);
    expect(box.committed).toBe(0);
    box.push(token(1));
    box.commit(1);
    box.commit(0);
    expect(box.committed).toBe(1);
    expect(box.push(token(2))).toEqual([]);
    box.commit(2);
    expect(box.committed).toBe(2);
  });
  it("rejects malformed, unknown and unsafe fields",()=>{
    for(const value of [null,[],1,"{",JSON.stringify({...token(1),extra:1}),
      ...[0,-1,1.1,2**53,"3"].map(n=>JSON.stringify({...token(1),seq:n})),
      JSON.stringify({type:"CONTEXT_SNAPSHOT",seq:1,context_id:"x",data:[]}),
      JSON.stringify({type:"PING",seq:1,challenge:null})]) expect(parse(value)).toBeUndefined();
    expect(parse('{"type":"PING","challenge":"","seq":1}')).toMatchObject({challenge:""});
  });
  it("caps retry intervals",()=>{
    expect(Array.from({length:8},(_,i)=>retryDelay(i))).toEqual([500,1000,2000,4000,8000,10000,10000,10000]);
  });
  it("keeps frozen segments referentially stable",()=>{
    const before=reduceFrame(new Session().read().turn,token(1),0);
    const called=reduceFrame(before,{type:"TOOL_CALL",seq:2,tool_name:"lookup",call_id:"a",args:{},stream_id:"s"},1);
    const returned=reduceFrame(called,{type:"TOOL_RESULT",seq:3,call_id:"a",result:{ok:true},stream_id:"s"},2);
    const after=reduceFrame(returned,token(4),3);
    expect(after.parts[0]).toBe(before.parts[0]);
    expect(after.parts.map(p=>p.kind)).toEqual(["text","tool","text"]);
  });
});
