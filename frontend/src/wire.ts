import {parse, type Frame} from "./protocol";

export type Notice = {kind:"open"} | {kind:"close";reason:string} |
  {kind:"frame";frame?:Frame;received:number};
export type Command = {type:string;[key:string]:unknown};

// Shared by the dedicated worker and browsers without Worker support.
export function openWire(url:string, notify:(event:Notice)=>void){
  const ws=new WebSocket(url);
  const echoed=new Map<number,string>();
  ws.onopen=()=>notify({kind:"open"});
  ws.onclose=e=>notify({kind:"close",reason:e.reason});
  ws.onmessage=e=>{
    const received=Date.now();
    const frame=parse(e.data);
    if(frame?.type==="PING" && echoed.get(frame.seq)!==frame.challenge && ws.readyState===WebSocket.OPEN){
      ws.send(JSON.stringify({type:"PONG",echo:frame.challenge}));
      echoed.set(frame.seq,frame.challenge);
    }
    notify({kind:"frame",frame,received});
  };
  return (message:Command)=>{
    if(message.type==="close")return ws.close();
    if(message.type==="USER_MESSAGE")echoed.clear();
    if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(message));
  };
}

