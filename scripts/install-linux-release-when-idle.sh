#!/bin/sh
set -eu
umask 077

project_root=${1:?project root is required}
service_name=${2:?service name is required}
staged_root=${3:?staged release path is required}
revision=${4:?revision is required}
port=${5:-8787}
poll_seconds=${POLL_SECONDS:-15}
max_wait_seconds=${MAX_WAIT_SECONDS:-3600}
health_attempts=${HEALTH_ATTEMPTS:-12}
runtime_dir="$project_root/.runtime"
journal=${RUNNER_JOURNAL_PATH:-"$runtime_dir/codex-runner-state.json"}

case "$revision" in ''|*[!a-zA-Z0-9._-]*) echo "Invalid revision identifier" >&2; exit 1 ;; esac
for number in "$port" "$poll_seconds" "$max_wait_seconds" "$health_attempts"; do
  case "$number" in ''|*[!0-9]*) echo "Invalid numeric rollout option" >&2; exit 1 ;; esac
done
mkdir -p "$runtime_dir"
log_path="$runtime_dir/install-$revision.log"
log() { printf '%s %s\n' "$(date --iso-8601=seconds)" "$*" >> "$log_path"; }

validate_build() {
  test -s "$1/dist/index.html" && test -s "$1/dist-server/server/index.js" &&
    test ! -e "$1/dist/dist" && test ! -e "$1/dist-server/dist-server"
}

if ! validate_build "$staged_root" || ! validate_build "$project_root"; then
  log "invalid release or rollback build: expected both top-level entry points"
  exit 1
fi

# The Contabo host may have the separately maintained Claude integration.
# An unported bundle must not remove provider support during this rollout.
if [ -f "$project_root/dist-server/server/claudeSession.js" ] &&
   [ ! -f "$staged_root/dist-server/server/claudeSession.js" ]; then
  log "candidate lacks the deployed Claude integration; refusing to replace it"
  exit 1
fi

token=$(node --input-type=commonjs -e '
  const fs = require("node:fs");
  const path = require("node:path");
  const root = process.argv[1];
  process.stdout.write(require(path.join(root, "node_modules", "dotenv")).parse(fs.readFileSync(path.join(root, ".env"))).CONTROL_TOKEN || "");
' "$project_root")
case "$token" in ''|*[!a-zA-Z0-9._~+/:=-]*) log "missing or unsupported control token"; exit 1 ;; esac

request() {
  printf 'header = "x-control-token: %s"\n' "$token" |
    curl -fsS --max-time 8 -K - "http://127.0.0.1:$port$1"
}

journal_idle() {
  python3 -c 'import json,sys; p=json.load(open(sys.argv[1]))["pending"]; sys.exit(not (isinstance(p,list) and not p))' "$journal"
}
is_idle() {
  state=$(request /api/state) && jobs=$(request /api/jobs) &&
    activity=$(request /api/chats/activity) && journal_idle &&
    printf '%s\n%s\n%s\n' "$state" "$jobs" "$activity" | python3 -c '
import json,sys
state,jobs,activity=[json.loads(line) for line in sys.stdin]
r=state["runner"]
sys.exit(not (r["activeJobs"]==r["queuedJobs"]==0 and isinstance(jobs["jobs"],list)
    and all(j["status"] not in ("queued","running") for j in jobs["jobs"])
    and isinstance(activity["runs"],list) and not activity["runs"]))
'
}
wait_for_health() {
  expect_dispatch=$1
  attempt=0
  while [ "$attempt" -lt "$health_attempts" ]; do
    attempt=$((attempt + 1))
    if systemctl is-active --quiet "$service_name" &&
       request /api/state >/dev/null && request /api/chats >/dev/null &&
       request /api/jobs >/dev/null && request / >/dev/null && request /login >/dev/null; then
      if [ "$expect_dispatch" != 1 ]; then return 0; fi
      if result=$(request /api/task-dispatch) &&
         printf '%s\n' "$result" | python3 -c 'import json,sys; j=json.load(sys.stdin);sys.exit(not isinstance(j.get("tasks"),list))' &&
         python3 - "$runtime_dir/task-dispatch.sqlite" "$(systemctl show -p User --value "$service_name")" <<'PY'
import os, pwd, stat, sys
base, user = sys.argv[1:]
uid = pwd.getpwnam(user or "root").pw_uid
for path in (base, base + "-wal", base + "-shm"):
    if path != base and not os.path.lexists(path):
        continue
    info = os.lstat(path)
    if not stat.S_ISREG(info.st_mode) or info.st_uid != uid or info.st_mode & 0o077:
        sys.exit(1)
PY
      then return 0
      fi
    fi
    sleep "$poll_seconds"
  done
  return 1
}

exec 9>"$runtime_dir/install.lock"
flock -n 9 || { log "another installer is active"; exit 1; }

backup=$(mktemp -d "$runtime_dir/install-backup.XXXXXX")
mkdir "$backup/next" "$backup/previous" "$backup/failed"
for directory in dist dist-server; do
  mkdir "$backup/next/$directory"
  cp -a -- "$staged_root/$directory/." "$backup/next/$directory/"
done
validate_build "$backup/next"
# Preserve cached chunks that callers with the previous HTML may still request.
if [ -d "$project_root/dist/assets" ]; then
  mkdir -p "$backup/next/dist/assets"
  for asset in "$project_root/dist/assets/"*; do
    [ -f "$asset" ] || continue
    target="$backup/next/dist/assets/${asset##*/}"
    if [ -e "$target" ]; then cmp -s "$asset" "$target" || { log "conflicting hashed asset"; exit 1; }
    else cp -p -- "$asset" "$target"
    fi
  done
fi
# systemd commonly uses a separate unprivileged service identity.
service_user=$(systemctl show -p User --value "$service_name")
service_user=${service_user:-root}
if [ "$(id -un)" != "$service_user" ]; then
  chown -R "$service_user" "$backup/next"
fi

started_at=$(date +%s)
consecutive=0
log "checking idle state; verified release staged at $backup"
while [ "$consecutive" -lt 4 ]; do
  if [ "$max_wait_seconds" -gt 0 ] && [ $(($(date +%s) - started_at)) -ge "$max_wait_seconds" ]; then
    log "timed out waiting for idle state"; exit 1
  fi
  if is_idle; then consecutive=$((consecutive + 1)); else consecutive=0; fi
  if [ "$consecutive" -lt 4 ]; then sleep "$poll_seconds"; fi
done
if ! is_idle; then log "service became busy before stop"; exit 1; fi

start_attempted=0
rollback() {
  result=$?
  trap - EXIT HUP INT TERM
  if [ "$result" -eq 0 ]; then exit 0; fi
  if [ "$start_attempted" -eq 1 ]; then
    # When a candidate accepted work, preserve it until a safe rollback window.
    if systemctl is-active --quiet "$service_name"; then
      if ! is_idle; then log "candidate may have active work; rollback deferred ($backup)"; exit "$result"; fi
    elif ! journal_idle; then
      log "candidate may have pending work; rollback deferred ($backup)"; exit "$result"
    fi
    if ! systemctl stop "$service_name"; then log "could not stop candidate; rollback deferred ($backup)"; exit "$result"; fi
    if ! journal_idle; then
      systemctl start "$service_name" || log "candidate needs manual restart"
      log "work arrived during rollback drain; no directories restored ($backup)"
      exit "$result"
    fi
  fi
  for directory in dist dist-server; do
    if [ -d "$backup/previous/$directory" ]; then
      if [ -e "$project_root/$directory" ]; then
        mv -T -- "$project_root/$directory" "$backup/failed/$directory"
      fi
      mv -T -- "$backup/previous/$directory" "$project_root/$directory"
    fi
  done
  if validate_build "$project_root" && systemctl reset-failed "$service_name" &&
     systemctl start "$service_name" && wait_for_health 0; then
    log "previous build restored and authenticated health verified ($backup)"
  else
    log "previous build needs manual health review ($backup)"
  fi
  exit "$result"
}

systemctl stop "$service_name"
trap rollback EXIT
trap 'exit 1' HUP INT TERM
if ! journal_idle; then log "work arrived during stop; restoring untouched service"; exit 1; fi
for directory in dist dist-server; do
  mv -T -- "$project_root/$directory" "$backup/previous/$directory"
  mv -T -- "$backup/next/$directory" "$project_root/$directory"
done
validate_build "$project_root"
systemctl reset-failed "$service_name"
start_attempted=1
systemctl start "$service_name"
wait_for_health "${VERIFY_TASK_DISPATCH:-0}"
printf '%s\n' "$revision" > "$backup/deployed-revision"
mv -T -- "$backup/deployed-revision" "$runtime_dir/deployed-revision"
trap - EXIT HUP INT TERM
log "release installed and authenticated health verified; previous build saved in $backup"
