import {afterEach,expect,it,vi} from "vitest";
import {Session} from "./session";

class Socket {
  static OPEN=1;
  static current:Socket;
  readyState=1;
  sent:Record<string,unknown>[]=[];
  onopen!:()=>void;
  onclose!:(event:{reason:string})=>void;
  onmessage!:(event:{data:string})=>void;
  constructor(){Socket.current=this;}
  send(data:string){this.sent.push(JSON.parse(data));}
  receive(frame:object){this.onmessage({data:JSON.stringify(frame)});}
  close(){this.readyState=3;this.onclose({reason:"drop"});}
}
function setup(){
  vi.useFakeTimers();
  vi.stubGlobal("window",globalThis);
  vi.stubGlobal("location",{search:""});
  vi.stubGlobal("Worker",undefined);
  vi.stubGlobal("WebSocket",Socket);
  const session=new Session();
  session.start();
  const ws=Socket.current;
  ws.onopen();
  session.ask("test");
  return {session,ws};
}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const token=(seq:number)=>({type:"TOKEN",seq,text:"x",stream_id:"s"});
const call={type:"TOOL_CALL",seq:1,call_id:"tc_415eead1",tool_name:"lookup",args:{},stream_id:"s"};
const ack={type:"TOOL_ACK",call_id:call.call_id};

it("echoes empty and valid heartbeats before publication despite RESUME 47 against reset history",()=>{
  const {session,ws}=setup();
  for(let seq=1;seq<=47;seq++)ws.receive(token(seq));
  session.commit(session.read().turn);
  ws.close();
  vi.advanceTimersByTime(500);
  const next=Socket.current;
  next.onopen();
  expect(next.sent).toEqual([{type:"RESUME",last_seq:47}]);
  for(const [index,challenge] of ["","0d6a2a57"].entries()){
    const stop=session.subscribe(()=>expect(next.sent.at(-1)).toEqual({type:"PONG",echo:challenge}));
    const ping={type:"PING",seq:index+1,challenge};
    next.receive(ping);
    next.receive(ping);
    stop();
  }
  expect(next.sent).toHaveLength(3);
});

it("holds replay until commit and sends once within two seconds despite delayed original",()=>{
  const {session,ws}=setup();
  vi.advanceTimersByTime(2800);
  expect(ws.sent.at(-1)?.type).toBe("RESUME");
  ws.receive(call);
  session.commit(session.read().turn);
  vi.advanceTimersByTime(1400);
  expect(ws.sent).not.toContainEqual(ack);
  ws.receive(call);
  vi.advanceTimersByTime(500);
  expect(ws.sent.filter(m=>m.type==="TOOL_ACK")).toEqual([ack]);
});

it("never ACKs an uncommitted card or a historical call after disconnect",()=>{
  const {session,ws}=setup();
  ws.receive(call);
  vi.advanceTimersByTime(1900);
  expect(ws.sent).not.toContainEqual(ack);
  ws.close();
  session.commit(session.read().turn);
  vi.advanceTimersByTime(500);
  const next=Socket.current;
  next.onopen();
  next.receive({...call,seq:2,call_id:"aborted"});
  session.commit(session.read().turn);
  expect(next.sent).toEqual([{type:"RESUME",last_seq:1}]);
});

it("cancels a deferred ACK when replay already includes its result",()=>{
  const {session,ws}=setup();
  vi.advanceTimersByTime(2800);
  ws.receive(call);
  session.commit(session.read().turn);
  ws.receive({type:"TOOL_RESULT",seq:2,call_id:call.call_id,result:{},stream_id:"s"});
  vi.advanceTimersByTime(2000);
  expect(ws.sent).not.toContainEqual(ack);
});
