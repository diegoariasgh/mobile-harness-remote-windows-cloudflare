import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskDispatch, readTaskBrief, type Task, type TaskSpec } from "../server/taskDispatch.js";
import type { CodexRunJob } from "../server/types.js";

const dir=mkdtempSync(join(tmpdir(),"remote-task-fixture-"));
const file=join(dir,"tasks.sqlite");
const settings={model:"fixture",reasoningEffort:"medium",speed:"default",updatedAt:""} as const;
const spec=(id:string,chatId:string,projectRoot:string,dependsOn:string[]=[]):TaskSpec=>({id,chatId,projectRoot,dependsOn,settings,prompt:"Synthetic task "+id});
const jobs=new Map<string,CodexRunJob>(), briefs=new Map<string,string>();
let budget=true;
let throwAfter=false;
let calls=0;
const hooks={
  load:()=>({count:[...jobs.values()].filter(job=>job.status==="running").length,jobs:[],budgetAvailable:budget}),
  busy:()=>false,
  find:(task:Task)=>jobs.get(task.requestId),
  dispatch(task:Task){
    calls++;
    if (throwAfter) throw Error("Injected lost response");
    const job={id:"job-"+calls,chatId:task.chatId,clientRequestId:task.requestId,status:"running"} as CodexRunJob;
    jobs.set(task.requestId,job);
    return job;
  },
  brief:(task:Task)=>readTaskBrief(briefs.get(task.requestId)??"",task),
  needsInput:()=>false,
  cancel(task:Task){
    const job=jobs.get(task.requestId);
    if (!job || job.id!==task.jobId) return false;
    job.status="stopped";
    return true;
  },
};
let store=new TaskDispatch(file,hooks);
const get=(id:string)=>store.get(id)!;
const state=(id:string)=>get(id).status;
try {
  const batch=[spec("a","worker-a","/tmp/demo-a"),spec("b","worker-b","/tmp/demo-a/sub"),
    spec("c","worker-c","/tmp/demo-c"),spec("d","worker-d","/tmp/demo-d",["a"])];
  store.accept("batch","parent",batch);
  assert.equal(store.accept("batch","parent",batch).length,4);
  assert.throws(()=>store.accept("batch","other",batch),/different/);
  budget=false;
  store.tick();
  assert.equal(calls,0);
  assert.match(get("a").reason,/budget/);
  budget=true;
  store.tick();
  assert.equal(calls,2);
  assert.equal(state("a"),"running");assert.equal(state("c"),"running");
  assert.equal(state("b"),"waiting");assert.equal(state("d"),"waiting");
  assert.throws(()=>store.action("a","stale","cancel"),/changed/);
  const a=get("a");
  jobs.get(a.requestId)!.status="completed";
  const marker=(task:Task)=>"REMOTE_TASK_RESULT "+JSON.stringify({
    taskId:task.id,requestId:task.requestId,outcome:"completed",result:"Fixture result",
    verification:"Fixture evidence",artifacts:["artifacts/result.md"],blocker:""
  });
  const malicious=marker(a).replace("artifacts/result.md","../result.md");
  assert.equal(readTaskBrief(malicious,a),null);
  briefs.set(a.requestId,marker(get("c")));
  store.tick();
  assert.equal(state("a"),"result-pending");assert.equal(state("d"),"waiting");
  briefs.set(a.requestId,marker(a));
  store.tick();
  assert.equal(state("a"),"completed");
  assert.equal(get("a").brief?.result,"Fixture result");
  store.action("c",get("c").requestId,"cancel");
  store.tick();
  assert.equal(state("c"),"canceled");
  assert.equal(state("d"),"running");
  const d=get("d");
  let steers=0;
  const send=async()=>{steers++;return "one-turn"};
  assert.equal((await store.steer(d,"input-a","refine",send)).status,"accepted");
  assert.equal((await store.steer(d,"input-a","refine",send)).status,"accepted");
  await assert.rejects(store.steer(d,"input-a","new text",send),/already used/);
  assert.equal(steers,1);
  jobs.get(d.requestId)!.status="failed";
  store.tick();
  assert.equal(state("d"),"failed");
  assert.notEqual(store.action("d",d.requestId,"retry").requestId,d.requestId);
  store.tick();
  assert.equal(state("d"),"running");
  for (const [id,job] of jobs) if (job.status==="running") { job.status="stopped"; assert.ok(id); }
  store.tick();
  throwAfter=true;
  store.accept("later","parent",[spec("e","worker-e","/tmp/demo-e")]);
  store.tick();
  assert.equal(state("e"),"unknown");
  const after=calls;
  store.close();
  store=new TaskDispatch(file,hooks);
  store.tick();
  assert.equal(calls,after);
  assert.throws(()=>store.action("e",get("e").requestId,"retry"),/never replayed/);
  assert.equal(get("a").brief?.result,"Fixture result");
  console.log("Task dispatcher: durable IDs, budget gate, overlapping workspace locks, dependency gate, matching briefs, targeted cancel/retry/steer and restart hold passed.");
} finally {
  store.close();
  rmSync(dir,{recursive:true});
}
