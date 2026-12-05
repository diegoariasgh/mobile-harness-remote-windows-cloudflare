import type { Application, RequestHandler } from "express";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { readTaskBrief, TaskDispatch, taskIdValid, type Task, type TaskSpec } from "./taskDispatch.js";
import type { ChatDetail, CodexRunJob, CodexRunSettings } from "./types.js";

export function installTaskRoutes(app: Application, auth: RequestHandler, options: {
  enabled: boolean;
  database: string;
  maxPromptLength: number;
  isFull: (access: unknown) => boolean;
  getChat: (id: string) => Promise<ChatDetail | undefined | null>;
  settings: (input: unknown) => CodexRunSettings;
  ready: () => Promise<void>;
  budgetAvailable: () => boolean;
  activeCount: () => number;
  reservations: () => CodexRunJob[];
  busy: (chat: string) => boolean;
  find: (task: Task) => CodexRunJob | undefined;
  dispatch: (task: Task, text: string) => CodexRunJob;
  needsInput: (task: Task) => boolean;
  cancel: (task: Task) => boolean;
  steer: (task: Task, text: string, inputId: string) => Promise<string | null>;
}) {
  if (!options.enabled) return null;
  const fullOnly: RequestHandler = (_req,res,next) => {
    if (!options.isFull(res.locals.remoteAccess)) {
      res.status(403).json({message:"Task dispatch requires full Remote access."});
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    next();
  };
  const id = (value: unknown) => typeof value === "string" && /^[\w.-]{1,160}$/.test(value);
  let routesReady = new Set<string>();
  const dispatcher = new TaskDispatch(options.database, {
    load: () => {
      const jobs = options.reservations().map(job => {
        let projectPath = job.projectPath;
        try { projectPath = fs.realpathSync(projectPath); } catch { projectPath = ""; }
        return { chatId: job.chatId, projectPath };
      });
      return { count:options.activeCount(), jobs, budgetAvailable:options.budgetAvailable() && jobs.every(job => Boolean(job.projectPath)) };
    },
    busy: options.busy,
    ready: task => routesReady.has(task.id),
    find: options.find,
    needsInput: options.needsInput,
    cancel: options.cancel,
    dispatch(task) {
      if (!routesReady.has(task.id)) throw Error("Routing could not be revalidated");
      const instructions = [
        "", "Remote task receipt: " + task.id + " / " + task.requestId,
        "Stay within the reviewed task. Report any blocker. End the final reply with a single line:",
        'REMOTE_TASK_RESULT {"taskId":' + JSON.stringify(task.id) + ',"requestId":' + JSON.stringify(task.requestId) +
          ',"outcome":"completed","result":"concise result","verification":"evidence or limits","artifacts":[],"blocker":""}',
        "Allowed outcomes: completed, failed, needs-input. Artifacts must be relative to this project. The server attaches the worker job ID. If required, put the notification marker after the result marker. Do not send a separate callback."
      ].join("\n");
      return options.dispatch(task, task.prompt + "\n" + instructions);
    },
    brief(task,job) {
      if (!job.codexTranscript?.promptVisible || !job.codexTranscript.responseVisible || !job.logPaths.lastMessage) return null;
      try {
        const fd = fs.openSync(job.logPaths.lastMessage, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
        try {
          const info = fs.fstatSync(fd);
          if (!info.isFile() || info.size > 200_000) return null;
          const buffer = Buffer.alloc(info.size);
          const length = fs.readSync(fd,buffer);
          return readTaskBrief(buffer.subarray(0,length).toString("utf8"),task);
        } finally { fs.closeSync(fd); }
      } catch { return null; }
    }
  });
  let working = false;
  const tick = async () => {
    if (working) return;
    working = true;
    try {
      await options.ready();
      const waiting = dispatcher.list().filter(t=>t.status==="waiting");
      const checked = await Promise.all(waiting.map(async task => {
        try {
          const chat = await options.getChat(task.chatId);
          return chat && chat.agent !== "claude" && fs.realpathSync(chat.projectPath) === task.projectRoot ? task.id : null;
        } catch { return null; }
      }));
      routesReady = new Set(checked.filter((item): item is string => item !== null));
      dispatcher.tick();
    } catch (error) {
      console.error("Task dispatcher cycle unavailable", error instanceof Error ? error.name : "Error");
    } finally { working = false; }
  };
  const publicTask = ({prompt:_prompt, projectRoot:_root, ...task}:Task) => task;
  app.get("/api/task-dispatch",auth,fullOnly,(_req,res)=>{
    res.json({ tasks:dispatcher.list().map(publicTask), limit:10 });
  });
  app.post("/api/task-dispatch",auth,fullOnly,async(req,res)=>{
    try {
      const { batchId, parent, tasks, confirmed } = req.body ?? {};
      if (!taskIdValid(batchId) || !id(parent) || confirmed!==true || !Array.isArray(tasks) || tasks.length<1 || tasks.length>5)
        throw Error("Provide a reviewed batch of one to five tasks, with an explicit destination per task.");
      const prior = new Set<string>();
      for (const task of tasks) {
        if (!task || !taskIdValid(task.id) || prior.has(task.id) || !id(task.chatId) || task.chatId===parent ||
            typeof task.projectPath!=="string" || task.projectPath.length>4096 ||
            typeof task.prompt!=="string" || !task.prompt.trim() || task.prompt.length>Math.min(8000,options.maxPromptLength-2000) ||
            !Array.isArray(task.dependsOn) || !task.dependsOn.every((d: unknown)=>typeof d==="string" && prior.has(d)) ||
            !task.settings || !["model","reasoningEffort","speed"].every(key=>typeof task.settings[key]==="string"))
          throw Error("Check task IDs, prompt, explicit settings and dependencies. A dependency must be an earlier item.");
        prior.add(task.id);
      }
      const digest = createHash("sha256").update(JSON.stringify([parent,tasks.map(task=>[
        task.id,task.chatId,task.projectPath,task.prompt,task.dependsOn,
        task.settings.model,task.settings.reasoningEffort,task.settings.speed
      ])])).digest("hex");
      const recorded = dispatcher.recorded(batchId,digest);
      if (recorded) {
        res.status(202).json({tasks:recorded.map(publicTask)});
        return;
      }
      if (!await options.getChat(parent)) throw Error("Parent chat is unavailable.");
      const specs: TaskSpec[] = [];
      for (const task of tasks) {
        const worker=await options.getChat(task.chatId);
        if (!worker || worker.projectPath!==task.projectPath) throw Error("Worker project or destination changed. Review the batch again.");
        if (worker.agent==="claude") throw Error("Tracked dispatch is limited to Codex until other provider budgets can be checked.");
        const settings=options.settings(task.settings);
        specs.push({id:task.id,chatId:worker.id,projectRoot:fs.realpathSync(worker.projectPath),
          prompt:task.prompt.trimEnd(),dependsOn:[...new Set<string>(task.dependsOn)],settings:{...settings,updatedAt:""}});
      }
      res.status(202).json({tasks:dispatcher.accept(batchId,parent,specs,digest).map(publicTask)});
      void tick();
    } catch (error) {
      res.status(409).json({message:error instanceof Error && !("code" in error) ? error.message : "The reviewed batch could not be recorded."});
    }
  });
  app.get("/api/task-dispatch/:id/artifact/:index",auth,fullOnly,(req,res)=>{
    const task = taskIdValid(req.params.id) ? dispatcher.get(req.params.id) : undefined;
    const index = /^\d{1,2}$/.test(String(req.params.index)) ? Number(req.params.index) : -1;
    const relative = task?.brief?.artifacts[index];
    if (!task || !relative?.startsWith("artifacts/") || !/\.(?:md|txt|pdf|png|jpg|json|csv)$/i.test(relative)) {
      res.sendStatus(404);
      return;
    }
    let fd: number | undefined;
    try {
      const expected = path.join(task.projectRoot,"artifacts");
      // Resolve both sides and reject symlinked directories and escaped files.
      if (fs.realpathSync(expected) !== expected) throw Error("Artifact root changed");
      const file = fs.realpathSync(path.join(task.projectRoot,relative));
      if (!file.startsWith(expected + path.sep)) throw Error("Artifact outside project");
      fd = fs.openSync(file,fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      const info = fs.fstatSync(fd);
      if (!info.isFile() || info.size > 20 * 1024 * 1024) throw Error("Artifact unavailable");
      res.attachment(path.basename(relative));
      res.setHeader("Content-Type","application/octet-stream");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Content-Length",info.size);
      const stream=fs.createReadStream(file,{fd,autoClose:true});
      fd=undefined;
      res.once("close",()=>stream.destroy());
      stream.once("error",()=>res.destroy());
      stream.pipe(res);
    } catch {
      if (fd!==undefined) fs.closeSync(fd);
      if (!res.headersSent) res.status(404).json({message:"Artifact is unavailable."});
    }
  });
  app.post("/api/task-dispatch/:id/action",auth,fullOnly,(req,res)=>{
    try {
      const {action,requestId}=req.body ?? {};
      if (!taskIdValid(req.params.id) || typeof requestId!=="string" || !["cancel","retry","close"].includes(action)) throw Error("Invalid task action.");
      res.json({task:publicTask(dispatcher.action(req.params.id,requestId,action))});
      void tick();
    } catch (error) {
      res.status(409).json({message:error instanceof Error ? error.message : "Task action rejected."});
    }
  });
  app.post("/api/task-dispatch/:id/steer",auth,fullOnly,async(req,res)=>{
    try {
      const {text,requestId,inputId}=req.body ?? {};
      if (!taskIdValid(req.params.id) || !taskIdValid(inputId) || typeof requestId!=="string" ||
          typeof text!=="string" || !text.trim() || text.length>options.maxPromptLength) throw Error("Invalid task steering request.");
      const task=dispatcher.get(req.params.id);
      if (!task?.jobId || task.requestId!==requestId || task.status!=="running") throw Error("The exact task attempt is no longer running.");
      const result=await dispatcher.steer(task,inputId,text,()=>options.steer(task,text,inputId));
      res.json(result);
    } catch {
      res.status(409).json({message:"Steering not confirmed. Inspect this worker; no automatic replay."});
    }
  });
  const timer = setInterval(()=>void tick(),5000);
  timer.unref();
  return {
    close() { clearInterval(timer); dispatcher.close(); },
    conflicts(project: string) { return dispatcher.conflicts(project); }
  };
}
