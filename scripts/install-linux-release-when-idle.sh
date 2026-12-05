#!/bin/sh
set -eu

project_root=${1:?project root is required}
service_name=${2:?service name is required}
staged_root=${3:?staged release path is required}
revision=${4:?revision is required}
port=${5:-8787}
poll_seconds=${POLL_SECONDS:-5}
max_wait_seconds=${MAX_WAIT_SECONDS:-0}
started_at=$(date +%s)
runtime_dir="$project_root/.runtime"
log_path="$runtime_dir/install-$revision.log"

mkdir -p "$runtime_dir"

log() {
  printf '%s %s\n' "$(date --iso-8601=seconds)" "$*" >> "$log_path"
}

validate_build() {
  test -s "$1/dist/index.html" && test -s "$1/dist-server/server/index.js"
}

if ! validate_build "$staged_root"; then
  log "invalid staged release: expected dist/index.html and dist-server/server/index.js"
  exit 1
fi

token=$(sed -n 's/^[[:space:]]*CONTROL_TOKEN[[:space:]]*=[[:space:]]*//p' "$project_root/.env" | tail -n 1)
token=$(printf '%s' "$token" | tr -d '\r' | sed 's/^"//; s/"$//; s/^'"'"'//; s/'"'"'$//')

is_idle() {
  payload=$(curl -fsS --max-time 10 -H "x-control-token: $token" "http://127.0.0.1:$port/api/state") || return 1
  printf '%s' "$payload" | python3 -c '
import json, sys
runner = (json.load(sys.stdin).get("runner") or {})
active = int(runner.get("activeJobs") or 0)
queued = int(runner.get("queuedJobs") or 0)
raise SystemExit(0 if active == 0 and queued == 0 else 1)
'
}

# Serialize installers.
exec 9>"$runtime_dir/install.lock"
flock -n 9 || { log "another installer is active"; exit 1; }

log "queued staged_root=$staged_root service=$service_name"
while :; do
  now=$(date +%s)
  if [ "$max_wait_seconds" -gt 0 ] && [ $((now - started_at)) -ge "$max_wait_seconds" ]; then
    log "timed out waiting for idle state"
    exit 1
  fi

  if is_idle; then
    sleep "$poll_seconds"
    if is_idle; then
      break
    fi
  fi
  sleep "$poll_seconds"
done

wait_for_health() {
  attempt=0
  while [ "$attempt" -lt 12 ]; do
    attempt=$((attempt + 1))
    if curl -fsS --max-time 10 "http://127.0.0.1:$port/api/health" >/dev/null &&
       curl -fsS --max-time 10 "http://127.0.0.1:$port/" >/dev/null; then
      return 0
    fi
    sleep 5
  done
  return 1
}

backup=$(mktemp -d "$runtime_dir/install-backup.XXXXXX")
mkdir "$backup/next" "$backup/previous" "$backup/failed"
cp -a "$staged_root/dist" "$staged_root/dist-server" "$backup/next/"
validate_build "$backup/next"
for directory in dist dist-server; do
  test -d "$project_root/$directory"
done

rollback() {
  status=$?
  trap - EXIT
  if [ "$status" -ne 0 ]; then
    log "installation failed; restoring build from $backup"
    systemctl stop "$service_name"
    for directory in dist dist-server; do
      if [ -e "$backup/previous/$directory" ]; then
        if [ -e "$project_root/$directory" ]; then
          mv -T -- "$project_root/$directory" "$backup/failed/$directory"
        fi
        mv -T -- "$backup/previous/$directory" "$project_root/$directory"
      fi
    done
    if systemctl start "$service_name" && wait_for_health; then
      log "previous build restored and health check passed"
    else
      log "previous build restored but service failed health verification"
    fi
  fi
  exit "$status"
}

if ! is_idle; then
  log "service became busy during release preparation"
  exit 1
fi
log "idle confirmed; installing release"
systemctl stop "$service_name"
trap rollback EXIT
for directory in dist dist-server; do
  mv -T -- "$project_root/$directory" "$backup/previous/$directory"
  mv -T -- "$backup/next/$directory" "$project_root/$directory"
done

# Preserve installation of other release files without merging build directories.
for entry in "$staged_root"/* "$staged_root"/.[!.]* "$staged_root"/..?*; do
  case ${entry##*/} in dist|dist-server) continue ;; esac
  if [ -e "$entry" ] || [ -L "$entry" ]; then
    cp -a -- "$entry" "$project_root/"
  fi
done

validate_build "$project_root"
systemctl start "$service_name"
wait_for_health
printf '%s\n' "$revision" > "$backup/deployed-revision"
mv -T -- "$backup/deployed-revision" "$runtime_dir/deployed-revision"
trap - EXIT
log "release installed and health check passed; previous build saved in $backup"
rm -rf -- "$staged_root"
