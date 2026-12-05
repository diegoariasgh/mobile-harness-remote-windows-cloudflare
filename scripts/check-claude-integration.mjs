import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const root = await fs.mkdtemp(path.join(os.tmpdir(), "remote-claude-fixture-"));
let child;
try {
  const full = randomBytes(24).toString("hex");
  const scoped = randomBytes(24).toString("hex");
  const home = path.join(root, "home");
  const projects = path.join(root, "projects");
  const fixtureBin = path.join(root, "bin");
  for (const dir of [home, projects, fixtureBin]) await fs.mkdir(dir);
  await fs.cp(path.join(repo, "skills"), path.join(root, "skills"), { recursive: true });
  for (const dir of ["dist", "dist-server"]) await fs.symlink(path.join(repo, dir), path.join(root, dir));
  // Ensure the only sudo in PATH is a fixture. It never invokes a real launcher.
  await fs.writeFile(path.join(fixtureBin, "sudo"), `#!/bin/sh
[ "$1" = -n ] && [ "$2" = -u ] && [ "$3" = fixture-agent ] && [ "$4" = /synthetic/claude-launcher ] || exit 98
case "$5" in
  --list-sessions) exit 0 ;;
  --read-session) printf '%s\\n' '{"found":false,"messages":[]}' ;;
  *) exit 99 ;;
esac
`, { mode: 0o700 });
  const listener=net.createServer();
  await new Promise(resolve=>listener.listen(0,"127.0.0.1",resolve));
  const port=listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  child=spawn(process.execPath,[path.join(root,"dist-server/server/index.js")],{
    cwd:root,env:{
      PATH:fixtureBin, HOME:home, CODEX_HOME:path.join(home,".codex"), CODEX_NEW_PROJECTS_ROOT:root,
      CLAUDE_PROJECTS_ROOT:projects, CLAUDE_AGENT_USER:"fixture-agent", CLAUDE_LAUNCHER_PATH:"/synthetic/claude-launcher",
      CODEX_RUN_MODE:"simulation", REMOTE_TASK_DISPATCH:"true", CONTROL_TOKEN:full, PORT:String(port)
    },stdio:["ignore","ignore","pipe"]
  });
  let diagnostic="";
  child.stderr.on("data",chunk=>{diagnostic=(diagnostic+chunk).slice(-1800)});
  const call=(route,{token,body}={})=>fetch("http://127.0.0.1:"+port+route,{
    method:body?"POST":"GET",headers:{...(token?{"x-control-token":token}:{}),...(body?{"Content-Type":"application/json"}:{})},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(2000)
  });
  let ready=false;
  for(let i=0;i<80&&!ready;i++){
    try {ready=(await call("/api/live")).ok} catch {}
    if(child.exitCode!==null) break;
    if(!ready) await sleep(100);
  }
  assert.ok(ready,diagnostic);
  assert.equal((await call("/api/task-dispatch")).status,401);
  assert.equal((await call("/api/chats")).status,401);
  const post=await call("/api/projects",{token:full,body:{name:"Claude Fixture",agent:"claude"}});
  assert.equal(post.status,201);
  const payload=await post.json();
  assert.equal(payload.chat.agent,"claude");
  assert.match(payload.chat.id,/^claude-/);
  const listing=await (await call("/api/chats",{token:full})).json();
  assert.ok(listing.projects.flatMap(project=>project.chats).some(chat=>chat.id===payload.chat.id));
  const exact="/api/chats/"+payload.chat.id;
  assert.equal((await call(exact,{token:full})).status,200);
  assert.equal((await call("/api/chats",{token:full,body:{agent:"claude",projectPath:home}})).status,400);
  const dispatch=await (await call("/api/task-dispatch",{token:full})).json();
  assert.deepEqual(dispatch.tasks,[]);
  const parent=await call("/api/chats",{token:full,body:{agent:"claude",projectPath:payload.projectPath,title:"Intake fixture"}});
  assert.equal(parent.status,201);
  const review=await call("/api/task-dispatch",{token:full,body:{
    batchId:randomUUID(),parent:(await parent.json()).chat.id,confirmed:true,tasks:[{
      id:randomUUID(),chatId:payload.chat.id,projectPath:payload.projectPath,prompt:"Synthetic rejected request",
      settings:{model:"fixture",reasoningEffort:"medium",speed:"default"},dependsOn:[]
    }]
  }});
  assert.equal(review.status,409);
  assert.match((await review.json()).message,/limited to Codex/);
  const scope={id:"fixture",tokenHash:createHash("sha256").update(scoped).digest("hex"),
    chatId:payload.chat.id,chatTitle:"Fixture",projectName:"Fixture",projectPath:payload.projectPath,
    model:"fixture",reasoningEffort:"medium",speed:"default"};
  await fs.writeFile(path.join(root,".runtime","access-tokens.json"),JSON.stringify({version:1,tokens:[scope]}));
  assert.equal((await call(exact,{token:scoped})).status,200);
  assert.equal((await call("/api/task-dispatch",{token:scoped})).status,403);
  assert.equal((await call("/api/chats/claude-00000000-0000-0000-0000-000000000001",{token:scoped})).status,403);
  assert.equal((await call("/api/projects",{token:scoped,body:{name:"Denied",agent:"claude"}})).status,403);
  console.log("Claude/dispatcher integration: isolated HTTP routes and scoped-token restrictions passed (mocked launcher, simulation mode).");
} finally {
  if(child && child.exitCode===null){
    const exited=new Promise(resolve=>child.once("exit",resolve));
    child.kill(); await exited;
  }
  await fs.rm(root,{recursive:true});
}
