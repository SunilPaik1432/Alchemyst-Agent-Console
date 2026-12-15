import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

const base = process.env.CONSOLE_URL || "http://127.0.0.1:3100";
const health = await fetch("http://127.0.0.1:4748/health").then(r=>r.json());
if (health.mode !== "chaos" || health.connected) throw Error("Need an idle chaos server on 4748");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport:{width:1280,height:860}});
  const encoder = await browser.newPage();
  // Capture browser pixels and burn in labels separately, outside application code.
  await encoder.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=1280; canvas.height=920;
    const ctx=canvas.getContext("2d");
    const rec=new MediaRecorder(canvas.captureStream(10),{mimeType:"video/mp4;codecs=vp9",videoBitsPerSecond:1500000});
    const chunks=[];
    rec.ondataavailable=e=>chunks.push(e.data);
    window.frame=async ([url,label])=>{
      const img=new Image();
      img.src=url;
      await img.decode();
      ctx.fillStyle="#075f58";ctx.fillRect(0,0,1280,60);
      ctx.fillStyle="white";ctx.font="bold 21px Arial";ctx.fillText(label,28,38,1220);
      ctx.drawImage(img,0,60);
      if(rec.state==="inactive")rec.start();
    };
    window.finish=()=>new Promise(resolve=>{
      rec.onstop=()=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result.split(",")[1]);
        reader.readAsDataURL(new Blob(chunks));
      };
      rec.stop();
    });
  });
  let paused=false, busy=false;
  let label="Connecting", stop=false, highest=0, live=true;
  const start=Date.now();
  const mark=msg=>{
    label=(live?"Official chaos  /  ":"Deterministic WebSocket fixture  /  ")+msg;
    console.log(Math.round((Date.now()-start)/1000),label);
  };
  page.on("websocket",socket=>{
    if(!live)return;
    socket.on("close",()=>{if(live)mark("Socket dropped · preserving the rendered prefix")});
    socket.on("framesent",({payload})=>{
      const f=JSON.parse(payload.toString());
      if(f.type==="USER_MESSAGE")highest=0;
      if(f.type==="RESUME")mark("RESUME from committed sequence "+f.last_seq);
      if(f.type==="PONG"&&!f.echo)mark("Corrupt heartbeat · empty challenge echoed");
    });
    socket.on("framereceived",({payload})=>{
      const f=JSON.parse(payload.toString());
      if(f.seq>highest+1)mark("Out of order · received #"+f.seq+" while expecting #"+(highest+1));
      highest=Math.max(f.seq,highest);
      if(payload.length>500000)mark("Oversized context · "+Math.round(payload.length/1024)+" KiB");
      if(f.type==="TOOL_CALL")mark("Tool interruption · "+f.tool_name);
    });
  });
  const open=async()=>{
    await page.goto(base+"/?port=4748");
    await page.locator(".online").waitFor({timeout:8000});
  };
  const ask=async prompt=>{
    await page.locator("textarea").fill(prompt);
    await page.getByLabel("Send",{exact:true}).click({timeout:3000});
  };
  const tab=name=>page.getByRole("button",{name,exact:true}).click({timeout:2000});
  await open();
  const capture=(async()=>{
    while(!stop){
      if(paused){await wait(100);continue;}
      busy=true;
      const shot=await page.screenshot({type:"jpeg",quality:88,timeout:1800}).catch(()=>null);
      busy=false;
      if(!shot)continue;
      await encoder.evaluate(args=>window.frame(args),["data:image/jpeg;base64,"+shot.toString("base64"),label]);
      await wait(95);
    }
  })();
  mark("Live session · schema inspection");
  await ask("Explore the database schema");
  await wait(6500);
  await tab("Context");
  await wait(3500);
  await page.getByRole("button",{name:/expand tables/i}).first().click({timeout:1500}).catch(()=>{});
  await wait(7000);
  await tab("Agent trace");
  for(const prompt of ["Compare datasets","Summarize the Q3 report","Generate a detailed document","hello"]){
    if(Date.now()-start>103000)break;
    await page.locator("textarea").fill(prompt);
    const button=page.getByLabel("Send",{exact:true});
    for(let i=0;i<20 && !await button.isEnabled();i++)await wait(1000);
    if(!await button.isEnabled())continue;
    mark(prompt);
    await button.click();
    await wait(16000);
  }
  while(Date.now()-start<120000)await wait(500);
  paused=true; while(busy)await wait(50); live=false;
  mark("Controlled replay · the mock server aborts generation on reconnect");
  let ws;
  // Playwright routes and socket overrides operate on the page global.
  await page.addInitScript(()=>Object.defineProperty(window,"Worker",{value:undefined}));
  await page.routeWebSocket("**/ws",socket=>{
    ws=socket;
    ws.onMessage(raw=>console.log("fixture outbound",raw.toString()));
  });
  await open();
  paused=false; await ask("Compare regional sales");
  const send=(seq,type,fields)=>ws.send(JSON.stringify({seq,type,stream_id:"demo",...fields}));
  const token=(seq,text)=>send(seq,"TOKEN",{text});
  await wait(3500);
  mark("Reordering · #3 arrives before #2, then #3 repeats");
  token(1,"Regional ");
  token(3,"increased ");
  await wait(3000);
  token(2,"sales ");
  token(3,"increased ");
  await wait(4500);
  mark("Mid-stream drop · reconnect and request replay from #3");
  const previous=ws;
  await previous.close({code:1011,reason:"demo"});
  await wait(3500);
  if(ws===previous)throw Error("No reconnect");
  token(3,"increased ");
  token(4,"in both markets. ");
  await wait(4500);
  mark("Rapid tool calls · two pending cards before either result");
  for(const [seq,region] of [[5,"East"],[6,"West"]])
    send(seq,"TOOL_CALL",{call_id:region,tool_name:"lookup_sales",args:{region}});
  await wait(5500);
  mark("Results return in reverse call order");
  send(7,"TOOL_RESULT",{call_id:"West",result:{growth:"8%"}});
  await wait(3500);
  send(8,"TOOL_RESULT",{call_id:"East",result:{growth:"12%"}});
  await wait(3500);
  token(9,"East grew 12% ");
  await wait(1200);
  token(10,"and West grew 8%.");
  await wait(3000);
  mark("Corrupt heartbeat · echo the empty challenge and stay connected");
  ws.send(JSON.stringify({seq:11,type:"PING",challenge:""}));
  await wait(5500);
  mark("Large context · 10,000 records with lazy expansion");
  const tables=Array.from({length:10000},(_,id)=>({id,description:"Regional sales data ".repeat(4)}));
  const snapshot=(seq,data)=>ws.send(JSON.stringify({seq,type:"CONTEXT_SNAPSHOT",context_id:"sales",data}));
  snapshot(12,{tables,period:"Q2"});
  await tab("Context");
  await wait(2500);
  await page.getByRole("button",{name:/expand tables/i}).click();
  await wait(5000);
  mark("Snapshot history · changes since the first snapshot");
  snapshot(13,{tables,period:"Q3",verified:true});
  await wait(4000);
  await page.getByLabel("Previous snapshot").click();
  await wait(2500);
  await page.getByLabel("Next snapshot").click();
  await wait(3000);
  await tab("Agent trace");
  send(14,"STREAM_END",{});
  await page.locator("[data-call]").first().click();
  mark("Linked trace · selecting a tool card finds its invocation");
  await wait(6000);
  stop=true;
  await capture;
  const bytes=Buffer.from(await encoder.evaluate(()=>window.finish()),"base64");
  await writeFile("../docs/chaos.mp4",bytes);
  console.log("Saved",bytes.length,"bytes");
} finally { await browser.close(); }

