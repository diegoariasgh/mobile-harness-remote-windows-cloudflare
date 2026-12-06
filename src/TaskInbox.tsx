import { useEffect, useRef, useState } from "react";
import type { WorkReceiptSnapshot } from "./WorkSheet";

type Settings = { model:string; reasoningEffort:string; speed:string };
type Chat = { agent?: "codex" | "claude"; id:string; title:string; projectName:string; projectPath:string };
type Draft = { id:string; prompt:string; chatId:string; dependsOn:string[]; settings:Settings };
type Task = {
  id:string; batch:string; parent:string; status:string; reason:string; chatId:string; requestId:string;
  jobId:string|null; attempt:number; settings:Settings;
  brief:{ result:string; verification:string; blocker:string; artifacts:string[] } | null;
};
type Capabilities = Record<string,{ reasoningEfforts:string[]; speeds:string[] }>;
type Api = <T>(url:string, init?:RequestInit)=>Promise<T>;

const endpoint = "/api/task-dispatch";
const unresolvedKey = "remote-task-submit-v1";
const json = (body:unknown) => ({ method:"POST", body:JSON.stringify(body) });
const message = (error:unknown) => error instanceof Error ? error.message : "Request not confirmed.";

export function TaskInbox(props:{
  api:Api; parent:string; chats:Chat[]; defaultSettings:Settings; capabilities:Capabilities;
  onOpen:(chat:string,job?:string)=>void;
  onReceipts?:(snapshot:WorkReceiptSnapshot)=>void;
  download:(url:string)=>Promise<Blob>;
}) {
  const {api,parent} = props;
  const [tasks,setTasks] = useState<Task[]>([]);
  const [available,setAvailable] = useState(false);
  const [raw,setRaw] = useState("");
  const [drafts,setDrafts] = useState<Draft[]>([]);
  const [batch,setBatch] = useState("");
  const [status,setStatus] = useState("");
  const [unresolved,setUnresolved] = useState(() => {
    try { return sessionStorage.getItem(unresolvedKey) ?? ""; } catch { return ""; }
  });
  const [busy,setBusy] = useState(false);
  const [steer,setSteer] = useState<Task|null>(null);
  const [instruction,setInstruction] = useState("");
  const [control,setControl] = useState<{task:Task; action:"retry"|"cancel"|"close"}|null>(null);
  const sending = useRef(false);
  const pollGeneration = useRef(0);
  const [receiptFreshness, setReceiptFreshness] = useState<WorkReceiptSnapshot["freshness"]>("loading");
  const noteUnresolved = (value:string) => {
    setUnresolved(value);
    try { if (value) sessionStorage.setItem(unresolvedKey,value); else sessionStorage.removeItem(unresolvedKey); } catch {}
  };
  useEffect(()=>{
    const controller=new AbortController();
    const update=async ()=>{
      if (sending.current) return;
      const generation = ++pollGeneration.current;
      if (!navigator.onLine) { setReceiptFreshness("stale"); return; }
      const current = () => !controller.signal.aborted && generation === pollGeneration.current && !sending.current;
      try {
        const response=await api<{tasks:Task[]}>(endpoint,{signal:controller.signal});
        if (current() && Array.isArray(response.tasks)) {
          setAvailable(true);
          setReceiptFreshness("current");
          setTasks(response.tasks);
          if (unresolved && response.tasks.some(task=>task.batch===unresolved)) {
            noteUnresolved("");
            setDrafts([]);
            setStatus("The reviewed batch is recorded.");
          }
        } else if (current()) setReceiptFreshness("stale");
      } catch {
        if (current()) setReceiptFreshness("stale");
        if (current() && unresolved) setStatus("Delivery unconfirmed. Keep this batch ID and check again when online.");
      }
    };
    void update();
    const timer=window.setInterval(update,5000);
    const offline = () => {
      pollGeneration.current++;
      setReceiptFreshness("stale");
    };
    window.addEventListener("online",update);
    window.addEventListener("offline",offline);
    return ()=>{
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("online",update);
      window.removeEventListener("offline",offline);
    };
  },[api,unresolved]);
  useEffect(() => {
    props.onReceipts?.({ receipts: tasks, freshness: receiptFreshness });
  }, [props.onReceipts, tasks, receiptFreshness]);
  if (!available) return null;
  const patch = (id:string, value:Partial<Draft>) => setDrafts(rows=>rows.map(row=>row.id===id?{...row,...value}:row));
  const selectSettings = (row:Draft, model:string) => {
    const capability=props.capabilities[model];
    if (!capability?.reasoningEfforts.length || !capability.speeds.length) return;
    patch(row.id,{settings:{model,reasoningEffort:capability.reasoningEfforts[0],speed:capability.speeds.includes("default")?"default":capability.speeds[0]}});
  };
  function preview() {
    const pieces=raw.split(/^\s*---\s*$/m).map(text=>text.trim()).filter(Boolean);
    if (!pieces.length || pieces.length>5) {setStatus("Enter one to five tasks, with --- on its own line between tasks.");return}
    setDrafts(pieces.map(prompt=>({id:crypto.randomUUID(),prompt,chatId:"",dependsOn:[],settings:{...props.defaultSettings,speed:"default"}})));
    setBatch(crypto.randomUUID());
    setStatus("Choose the exact worker and review every task before submitting.");
  }
  async function submit() {
    if (sending.current || unresolved || !batch) return;
    const reviewed=drafts.map(row=>({...row,projectPath:props.chats.find(chat=>chat.id===row.chatId)?.projectPath}));
    if (reviewed.some(row=>!row.projectPath || !row.prompt.trim())) {setStatus("Each task needs a prompt and an explicit worker destination.");return}
    sending.current=true;pollGeneration.current++;
    setBusy(true);
    noteUnresolved(batch);
    try {
      const response=await api<{tasks:Task[]}>(endpoint,json({batchId:batch,parent,tasks:reviewed,confirmed:true}));
      setTasks(previous=>[...previous.filter(task=>task.batch!==batch),...response.tasks]);
      noteUnresolved("");
      setDrafts([]);
      setRaw("");
      setStatus("Batch recorded. Follow the individual worker receipts below.");
    } catch (error) {
      // A server rejection differs from transport failure. In the latter case
      // retain the ID across reload and reconcile by polling, without replay.
      const http=(error as { httpStatus?:number }|null)?.httpStatus;
      if (http===409) {noteUnresolved("");setStatus(message(error));}
      else setStatus("Delivery unconfirmed. Checking for the same batch ID without resending.");
    } finally {sending.current=false;setBusy(false);}
  }
  async function action(task:Task, action:"cancel"|"retry"|"close") {
    if (sending.current) return;
    sending.current=true;pollGeneration.current++;setBusy(true);
    try {
      const result=await api<{task:Task}>(endpoint+"/"+task.id+"/action",json({action,requestId:task.requestId}));
      setTasks(previous=>previous.map(item=>item.id===task.id?result.task:item));
      setControl(null);
      setStatus("Request recorded for the selected attempt.");
    } catch (error) {setStatus(message(error));}
    finally {sending.current=false;setBusy(false);}
  }
  async function downloadArtifact(task:Task, name:string, index:number) {
    try {
      const blob=await props.download(endpoint+"/"+task.id+"/artifact/"+index);
      const url=URL.createObjectURL(blob);
      const anchor=document.createElement("a");
      anchor.href=url;
      anchor.download=name.split("/").at(-1) ?? "artifact";
      anchor.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
    } catch (error) {setStatus(message(error));}
  }
  async function sendSteering() {
    if (!steer || !instruction.trim() || sending.current) return;
    sending.current=true;pollGeneration.current++;setBusy(true);
    const task=steer;
    setSteer(null);
    const inputId=crypto.randomUUID();
    try {
      const result=await api<{status:string}>(endpoint+"/"+task.id+"/steer",json({text:instruction,requestId:task.requestId,inputId}));
      setStatus("Exact task steering: "+result.status+".");
    } catch {setStatus("Exact steering was not confirmed. Inspect the worker before sending again.");}
    finally {setInstruction("");sending.current=false;setBusy(false);}
  }
  return <section className="work-dispatch">
    <h3>Dispatched tasks</h3>
    <p>These receipts belong to the selected parent chat. Choose an exact Codex worker for each prompt.</p>
    <div role="status">{status}</div>
    {unresolved && <p>Checking batch <code>{unresolved}</code>. This tab will not resend it.</p>}
    {!unresolved && !drafts.length && <details>
      <summary>Review a new batch</summary>
      <label>Separate tasks with --- on its own line
        <textarea value={raw} onChange={event=>setRaw(event.target.value)} maxLength={40000}/>
      </label>
      <button type="button" onClick={preview}>Preview tasks</button>
    </details>}
    {drafts.length>0 && !unresolved && <div>
      {drafts.map((row,index)=>{
        const capability=props.capabilities[row.settings.model];
        return <fieldset key={row.id}><legend>Task {index+1}</legend>
          <label>Prompt<textarea value={row.prompt} maxLength={8000} onChange={event=>patch(row.id,{prompt:event.target.value})}/></label>
          <label>Project and worker<select value={row.chatId} onChange={event=>patch(row.id,{chatId:event.target.value})}>
            <option value="">Choose exact destination</option>
            {props.chats.filter(chat=>chat.id!==parent && chat.agent!=="claude").map(chat=><option key={chat.id} value={chat.id}>
              {chat.projectName} / {chat.title} ({chat.id.slice(0,8)})
            </option>)}
          </select></label>
          <label>Model<select value={row.settings.model} onChange={event=>selectSettings(row,event.target.value)}>
            {Object.keys(props.capabilities).map(model=><option key={model}>{model}</option>)}
          </select></label>
          <label>Reasoning<select value={row.settings.reasoningEffort} onChange={event=>patch(row.id,{settings:{...row.settings,reasoningEffort:event.target.value}})}>
            {capability?.reasoningEfforts.map(level=><option key={level}>{level}</option>)}
          </select></label>
          <label>Speed<select value={row.settings.speed} onChange={event=>patch(row.id,{settings:{...row.settings,speed:event.target.value}})}>
            {capability?.speeds.map(speed=><option key={speed}>{speed}</option>)}
          </select></label>
          {drafts.slice(0,index).map((prior,i)=><label key={prior.id}>
            <input type="checkbox" checked={row.dependsOn.includes(prior.id)} onChange={event=>
              patch(row.id,{dependsOn:event.target.checked?[...row.dependsOn,prior.id]:row.dependsOn.filter(id=>id!==prior.id)})}/>
            Wait for verified result from task {i+1}
          </label>)}
        </fieldset>;
      })}
      <button type="button" disabled={busy || drafts.some(row=>!row.chatId || !row.prompt.trim())} onClick={()=>void submit()}>Confirm and queue {drafts.length} tasks</button>
      <button type="button" disabled={busy} onClick={()=>setDrafts([])}>Discard preview</button>
    </div>}
    <ul>{tasks.filter(task=>task.parent===parent).slice().reverse().map(task=>{
      const chat=props.chats.find(item=>item.id===task.chatId);
      return <li key={task.id}>
        <strong>{task.status} · {chat ? chat.projectName+" / "+chat.title : task.chatId}</strong>
        <p>{task.reason}</p>
        <details><summary>Task and attempt receipt</summary>
          <div>Task <code>{task.id}</code></div>
          <div>Request <code>{task.requestId}</code></div>
          {task.jobId && <div>Job <code>{task.jobId}</code></div>}
          <div>{task.settings.model} · {task.settings.reasoningEffort} · {task.settings.speed}</div>
        </details>
        {task.brief && <div>
          <p>{task.brief.result}</p><p>Worker verification: {task.brief.verification}</p>
          {task.brief.blocker && <p>Blocker: {task.brief.blocker}</p>}
          {task.brief.artifacts.map((artifact,index)=>
            artifact.startsWith("artifacts/") && /\.(?:md|txt|pdf|png|jpg|json|csv)$/i.test(artifact)
              ? <button type="button" key={index} onClick={()=>void downloadArtifact(task,artifact,index)}>Download {artifact}</button>
              : <p key={index}>In worker: {artifact}</p>)}
        </div>}
        <button type="button" onClick={()=>props.onOpen(task.chatId,task.jobId??undefined)}>Open worker</button>
        {["waiting","queued","running"].includes(task.status) &&
          <button type="button" disabled={busy} onClick={()=>setControl({task,action:"cancel"})}>Cancel task</button>}
        {["needs-input","result-pending"].includes(task.status) &&
          <button type="button" disabled={busy} onClick={()=>setControl({task,action:"close"})}>Close unresolved task</button>}
        {task.status==="failed" && <button type="button" disabled={busy} onClick={()=>setControl({task,action:"retry"})}>Retry task</button>}
        {task.status==="running" && <button type="button" disabled={busy} onClick={()=>{setSteer(task);setInstruction("");}}>Steer this attempt</button>}
      </li>;
    })}</ul>
    {control && <fieldset><legend>Confirm {control.action} for attempt {control.task.attempt}</legend>
      <p>Target job: {control.task.jobId ?? "still waiting"}</p>
      <button type="button" disabled={busy} onClick={()=>void action(control.task,control.action)}>Confirm {control.action}</button>
      <button type="button" disabled={busy} onClick={()=>setControl(null)}>Back</button>
    </fieldset>}
    {steer && <fieldset><legend>Steer job {steer.jobId}</legend>
      <label>Update for this active attempt<textarea value={instruction} onChange={event=>setInstruction(event.target.value)}/></label>
      <button type="button" disabled={busy || !instruction.trim()} onClick={()=>void sendSteering()}>Send steering update</button>
      <button type="button" disabled={busy} onClick={()=>setSteer(null)}>Back</button>
    </fieldset>}
  </section>;
}
