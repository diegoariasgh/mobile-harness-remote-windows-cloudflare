import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { installTaskRoutes } from "../server/taskRoutes.js";
import type { ChatDetail, CodexRunJob } from "../server/types.js";
const app=express();
app.use(express.json());
const root=fs.mkdtempSync(path.join(tmpdir(),"remote-route-fixture-"));
fs.mkdirSync(path.join(root,"artifacts"));
fs.writeFileSync(path.join(root,"artifacts","report.md"),"Synthetic report");
fs.symlinkSync("/etc/hosts",path.join(root,"artifacts","escape.md"));
const finalPath=path.join(root,"final.txt");
let launches=0;
const jobs=new Map<string,CodexRunJob>();
const settings={model:"fixture",reasoningEffort:"medium",speed:"default",updatedAt:""} as const;
const mount=installTaskRoutes(app,(req,res,next)=>{
  if (!req.headers.authorization) {res.sendStatus(401);return}
  res.locals.remoteAccess=req.headers.authorization;
  next();
},{
  enabled:true, database:":memory:", maxPromptLength:12000,
  isFull:access=>access==="admin",
  getChat:async id=>["parent","worker","another"].includes(id)?{id,projectPath:root} as ChatDetail:null,
  ready:async()=>{}, settings:()=>settings, activeCount:()=>0, reservations:()=>[],
  budgetAvailable:()=>true, busy:()=>false, needsInput:()=>false,
  find:task=>jobs.get(task.requestId),
  dispatch(task,text){
    assert.match(text,/REMOTE_TASK_RESULT/);
    const job={id:"fake-"+(++launches),chatId:task.chatId,clientRequestId:task.requestId,status:"running",
      logPaths:{lastMessage:finalPath,stdout:"",stderr:""},codexTranscript:{promptVisible:true,responseVisible:true,checkedAt:"",message:""}} as CodexRunJob;
    jobs.set(task.requestId,job);
    return job;
  },
  cancel:()=>false,
  steer:async()=>null,
})!;
const server=app.listen(0,"127.0.0.1");
try {
  await new Promise<void>(resolve=>server.once("listening",resolve));
  const port=(server.address() as {port:number}).port;
  const call=(suffix="",auth?:string,data?:unknown)=>fetch("http://127.0.0.1:"+port+"/api/task-dispatch"+suffix,{
    method:data?"POST":"GET",
    headers:{...(auth?{Authorization:auth}:{}),...(data?{"Content-Type":"application/json"}:{})},
    body:data?JSON.stringify(data):undefined
  });
  assert.equal((await call()).status,401);
  assert.equal((await call("","scoped")).status,403);
  const review={batchId:randomUUID(),parent:"parent",confirmed:true,tasks:[
    {id:randomUUID(),chatId:"worker",projectPath:root,prompt:"Synthetic prompt",settings,dependsOn:[]}
  ]};
  assert.equal((await call("","admin",{...review,confirmed:false})).status,409);
  assert.equal((await call("","admin",{...review,tasks:[{...review.tasks[0],projectPath:"/unreviewed"}]})).status,409);
  const answers=await Promise.all([call("","admin",review),call("","admin",review)]);
  assert.deepEqual(answers.map(response=>response.status),[202,202]);
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(launches,1);
  const list=await (await call("","admin")).json() as {tasks:Array<{jobId:string;prompt?:string;projectRoot?:string}>};
  assert.equal(list.tasks.length,1);
  assert.equal(list.tasks[0].jobId,"fake-1");
  assert.equal(list.tasks[0].prompt,undefined);
  assert.equal(list.tasks[0].projectRoot,undefined);
  assert.equal((await call("","admin",{...review,tasks:[{...review.tasks[0],prompt:"Changed"}]})).status,409);
  const taskId=review.tasks[0].id;
  const [job]=jobs.values();
  assert.ok(job.clientRequestId);
  fs.writeFileSync(finalPath,"REMOTE_TASK_RESULT "+JSON.stringify({
    taskId,requestId:job.clientRequestId,outcome:"completed",result:"Fixture result",
    verification:"Fixture evidence",artifacts:["artifacts/report.md","artifacts/escape.md"],blocker:""
  })+"\n<!-- codex-notification: Fixture work complete -->");
  job.status="completed";
  await new Promise(resolve=>setTimeout(resolve,5100));
  const artifact=await call("/"+taskId+"/artifact/0","admin");
  assert.equal(artifact.status,200);
  assert.equal(await artifact.text(),"Synthetic report");
  assert.equal((await call("/"+taskId+"/artifact/0","scoped")).status,403);
  assert.equal((await call("/"+taskId+"/artifact/1","admin")).status,404);
  console.log("Task routes: authentication, explicit reviewed project, duplicate POST, one receipt, redacted projection and bounded artifact links passed.");
} finally {
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  mount.close();
  fs.rmSync(root,{recursive:true});
}
