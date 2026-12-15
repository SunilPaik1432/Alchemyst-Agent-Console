import {openWire, type Command} from "./wire";
let send:(message:Command)=>void;
self.onmessage=({data}:MessageEvent<string|Command>)=>{
  if(typeof data==="string")send=openWire(data,event=>self.postMessage(event));
  else send(data);
};
