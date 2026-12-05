import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./install-linux-release-when-idle.sh", import.meta.url));
const dependencies = fileURLToPath(new URL("../node_modules", import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "remote-install-test-"));
const put = (file, content, mode = 0o600) => {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  fs.writeFileSync(file, content, {mode});
};

function check(mode) {
  const base=path.join(temp,mode), live=path.join(base,"live"), next=path.join(base,"staged");
  const bin=path.join(base,"bin"), control=path.join(base,"trace");
  put(path.join(live,".env"),"CONTROL_TOKEN=synthetic-fixture\n");
  fs.symlinkSync(dependencies,path.join(live,"node_modules"));
  put(path.join(live,".runtime","codex-runner-state.json"),JSON.stringify({pending:[]}));
  put(path.join(live,"dist","index.html"),"old");
  put(path.join(live,"dist","assets","old.js"),"old chunk");
  put(path.join(live,"dist-server","server","index.js"),"old");
  put(path.join(live,"unrelated.txt"),"keep");
  put(path.join(next,"unrelated.txt"),"must not copy");
  put(path.join(next,"dist","index.html"),"new");
  put(path.join(next,"dist","assets","new.js"),"new chunk");
  put(path.join(next,"dist-server",mode==="nested"?"dist-server":"server","index.js"),"new");
  if(mode==="provider") put(path.join(live,"dist-server","server","claudeSession.js"),"provider");
  put(path.join(bin,"systemctl"),`#!/bin/sh
[ "$#" -gt 0 ] || exit 99
case "$1" in
  show) id -un ;;
  stop) echo stop >> "$TRACE"; echo inactive > "$TRACE.state" ;;
  reset-failed) : ;;
  is-active) [ ! -f "$TRACE.state" ] || grep -qx active "$TRACE.state" ;;
  start)
    content=$(cat "$LIVE/dist-server/server/index.js")
    echo "start $content" >> "$TRACE"
    if [ "$MODE" = startup ] && [ "$content" = new ]; then exit 1; fi
    echo active > "$TRACE.state" ;;
  *) exit 99 ;;
esac
`,0o700);
  put(path.join(bin,"curl"),`#!/bin/sh
cat >/dev/null
for url; do :; done
case "$url" in
 */api/state) printf '%s' '{"runner":{"activeJobs":0,"queuedJobs":0}}' ;;
 */api/jobs) printf '%s' '{"jobs":[]}' ;;
 */api/chats/activity) printf '%s' '{"runs":[]}' ;;
 */api/chats) if [ "$MODE" = health ] && [ "$(cat "$LIVE/dist-server/server/index.js")" = new ]; then exit 22; fi ;;
 *) : ;;
esac
`,0o700);
  const run=spawnSync("sh",[script,live,"fixture.service",next,"fixture"],{
    encoding:"utf8",timeout:12000,
    env:{...process.env,PATH:bin+path.delimiter+process.env.PATH,LIVE:live,TRACE:control,MODE:mode,
      POLL_SECONDS:"0",MAX_WAIT_SECONDS:"5",HEALTH_ATTEMPTS:"1",VERIFY_TASK_DISPATCH:"0"}
  });
  assert.ifError(run.error);
  const want=mode==="success"?"new":"old";
  assert.equal(run.status===0,mode==="success",run.stderr);
  for(const entry of ["dist/index.html","dist-server/server/index.js"]) {
    assert.equal(fs.readFileSync(path.join(live,entry),"utf8"),want);
  }
  assert.equal(fs.readFileSync(path.join(live,"unrelated.txt"),"utf8"),"keep");
  assert.equal(fs.readFileSync(path.join(live,"dist/assets/old.js"),"utf8"),"old chunk");
  assert.equal(fs.existsSync(path.join(live,"dist-server/dist-server")),false);
  if(["nested","provider"].includes(mode)) assert.equal(fs.existsSync(control),false);
  else {
    assert.equal(fs.existsSync(path.join(live,".runtime/deployed-revision")),mode==="success");
    if(mode!=="success") {
      assert.match(fs.readFileSync(control,"utf8"),/start new[\s\S]*start old/);
      assert.match(fs.readFileSync(path.join(live,".runtime/install-fixture.log"),"utf8"),/previous build restored and authenticated health verified/);
    }
  }
}

try {
  for(const mode of ["success","nested","startup","health","provider"]) {
    check(mode);
    console.log("Linux installer simulation:",mode,"passed");
  }
} finally {fs.rmSync(temp,{recursive:true});}
