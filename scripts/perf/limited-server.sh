#!/usr/bin/env bash
# Give the local Supabase stack the memory and processors of a small hosted server (#3778).
# Linux only, on the test box. The database, the API and the sign-in service share one limit, as they do on the hosted server.
#
#   scripts/perf/limited-server.sh free|pro|default   # limit the running stack ("default": free memory, Supabase's own settings)
#   scripts/perf/limited-server.sh free-low           # "free" with only the guaranteed disk speed and one processor
#   scripts/perf/limited-server.sh off                # put the stack back
#   scripts/perf/limited-server.sh check free [users] # reset, seed, limit, load, report, put back. ERASES the local database.
#
# What it does not model, and how to read the report: scripts/perf/README.md, "Limited server".
set -euo pipefail
cd "$(dirname "$0")/../.."

stack="$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)"
db="supabase_db_$stack" rest="supabase_rest_$stack" auth="supabase_auth_$stack" kong="supabase_kong_$stack" small_rest="limited_rest_$stack"
group="/sys/fs/cgroup/limited-$stack" swap=/swap.limited

[ "$(uname)" = Linux ] || { echo "limited-server: Linux only. Use the test box." >&2; exit 2; }
root() { docker run --rm -i --privileged --pid=host --cgroupns=host "$(docker inspect -f '{{.Config.Image}}' "$db")" nsenter -t 1 -m -u -i -n -p -- bash -euc "$1"; }
sql() { docker exec -i "$db" psql -h localhost -U supabase_admin -d postgres -qAtX -v ON_ERROR_STOP=1 "$@"; }
ready() { for _ in $(seq 90); do docker exec "$db" pg_isready -h localhost -q && return 0; sleep 1; done; echo "limited-server: the database did not start" >&2; return 1; }
# The API answers 200 after it has read the schema. The gateway answers with any status when it is up.
answers() {
  local api; api="http://$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$1"):3000/"
  local gate; gate="http://$(docker port "$kong" 8000 | head -1)/auth/v1/health"
  for _ in $(seq 120); do curl -sfo /dev/null "$api" && curl -so /dev/null "$gate" && return 0; sleep 1; done
  echo "limited-server: the API did not answer" >&2; return 1
}
size() { node --input-type=module -e "import('$PWD/scripts/server-size.mjs').then(({ SIZES }) => console.log(SIZES['$1'].$2 ?? ''))"; }

SETTINGS=(work_mem=2184kB maintenance_work_mem=32MB effective_cache_size=384MB max_connections=60 jit=off max_parallel_workers_per_gather=1)

off() {
  docker rm -f "$small_rest" >/dev/null 2>&1 || true
  root "[ ! -d $group ] || { echo max > $group/memory.max; echo max > $group/cpu.max; }"
  for s in shared_buffers "${SETTINGS[@]%%=*}"; do sql -c "alter system reset $s"; done
  sql -c "alter role authenticator reset pgrst.db_prepared_statements"
  docker restart "$db" >/dev/null; ready; docker restart "$auth" >/dev/null; docker start "$rest" >/dev/null; docker restart "$kong" >/dev/null; answers "$rest"
  root "[ ! -d $group ] || rmdir $group; [ ! -f $swap ] || { swapoff $swap; rm $swap; }"
  echo "limited-server: off"
}

limit() {
  local memory cpu=200000 disk="riops=3000 wiops=3000"
  case "$1" in
    free|default) memory=320M ;;
    # The disk speed that the free server keeps when its allowance for short peaks is used up (Supabase documentation: 250 operations and 5 MB each second).
    free-low) memory=320M cpu=100000 disk="riops=250 wiops=250 rbps=5242880 wbps=5242880"; set -- free ;;
    pro) memory=850M ;;
    *) echo "limited-server: unknown size $1" >&2; exit 2 ;;
  esac
  local pool buffer plans; pool="$(size "$1" connections)" buffer="$(size "$1" buffer)" plans="$(size "$1" keepPlans)"
  # The hosted server swaps, so the copy needs swap too.
  root "[ -n \"\$(swapon --show)\" ] || { fallocate -l 3G $swap; chmod 600 $swap; mkswap -q $swap; swapon $swap; }
        mkdir -p $group; echo max > $group/memory.max; echo 2500M > $group/memory.swap.max; echo '$cpu 100000' > $group/cpu.max
        disk=\$(lsblk -ndo MAJ:MIN,TYPE | awk '\$2 == \"disk\" { print \$1; exit }'); echo \"\$disk $disk\" > $group/io.max"
  for s in "shared_buffers=${buffer:-224MB}" "${SETTINGS[@]}"; do sql -c "alter system set ${s%%=*} = '${s#*=}'"; done
  if [ -n "$plans" ]; then sql -c "alter role authenticator set pgrst.db_prepared_statements = '$plans'"; else sql -c "alter role authenticator reset pgrst.db_prepared_statements"; fi
  # The number of API connections is a start option of the API, so a second API container takes the place of the first.
  docker stop "$rest" >/dev/null; docker rm -f "$small_rest" >/dev/null 2>&1 || true
  docker restart "$db" >/dev/null; ready; docker restart "$auth" >/dev/null
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$rest" | grep '^PGRST_' | grep -v '^PGRST_DB_POOL=' \
    | docker run -d --name "$small_rest" --network "supabase_network_$stack" --network-alias "$rest" --env-file /dev/stdin -e "PGRST_DB_POOL=$pool" \
        "$(docker inspect -f '{{.Config.Image}}' "$rest")" >/dev/null
  docker restart "$kong" >/dev/null   # the gateway remembers the address of the first API container
  answers "$small_rest"
  # The hosted service sends its answers compressed and the local gateway does not, which makes a large answer look about ten
  # times slower on a phone line. A restart of the gateway writes this file again, so "off" removes the change.
  docker exec -u 0 "$kong" sh -c 'sed -i "1i gzip on; gzip_types application/json application/vnd.pgrst.object+json; gzip_proxied any; gzip_comp_level 5;" /usr/local/kong/nginx-kong.conf \
    && /usr/local/openresty/nginx/sbin/nginx -p /usr/local/kong -c nginx.conf -s reload' 2>/dev/null
  # Move the processes into the shared group. Memory that they take from now on counts against the limit.
  root "for c in $(docker inspect -f '{{.Id}}' "$db" "$small_rest" "$auth" | tr '\n' ' '); do
          for p in \$(cat /sys/fs/cgroup/system.slice/docker-\$c.scope/cgroup.procs); do echo \$p > $group/cgroup.procs || true; done; done
        echo $memory > $group/memory.max; echo \"limited-server: $1, memory \$(cat $group/memory.max), \$(wc -l < $group/cgroup.procs) processes\""
}

case "${1:-}" in
  off) off ;;
  check)
    size="${2:?free, free-low, pro or default}" users="${3:-100}"
    trap off EXIT
    scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -1
    # The server sizes were chosen without the large invoice and timesheet sets (#2480); keep the same data.
    docker exec -i "$db" psql -U postgres -qX -v invoices=0 -v timesheet_lines=0 < <(cat scripts/perf/large-org-seed.sql scripts/perf/large-org-field-seed.sql) | tail -2
    # Contract items and progress lines for those reports, and the costs of each day, so that the daily sales (#3953) and daily profit screens have rows to read.
    docker exec -i "$db" psql -U postgres -qX < <(cat scripts/perf/daily-sales-seed.sql scripts/perf/daily-profit-seed.sql) | tail -2
    # 20,000 payment requests with their lists: the load opens those screens too, and stops when the lists are missing.
    docker exec -i "$db" psql -U postgres -qX < scripts/perf/payment-requests-seed.sql > /dev/null
    # The harder state: named approvers of spending.
    docker exec -i "$db" psql -h localhost -U supabase_admin -d postgres -qX < scripts/perf/zz-named.sql
    sql -c 'vacuum analyze' 2>/dev/null
    # `supabase status` needs the API container that the limits replace, so read it first.
    status="$(supabase status -o env 2>/dev/null)"
    SUPABASE_ANON_KEY="$(sed -n 's/^ANON_KEY="\(.*\)"/\1/p' <<<"$status")"; export SUPABASE_ANON_KEY
    limit "$size"
    # The first run fills the memory, and its result is not used. When the memory is full for the first time, the server moves
    # a large part to disk at once and stands still for some seconds. That happens once, so it must be over before the measurement.
    load() { node scripts/perf/load-mix.mjs --users "$users" --url "$(sed -n 's/^API_URL="\(.*\)"/\1/p' <<<"$status")" --db "$stack" "$@"; }
    memory() { root "echo \"memory $1: \$((\$(cat $group/memory.current) / 1048576)) MB in use, \$((\$(cat $group/memory.swap.current) / 1048576)) MB on disk\""; }
    procs() { root 'for p in $(cat '$group'/cgroup.procs); do awk "/^Name/{n=\$2} /^VmSwap/{s=\$2} /^RssAnon/{r=\$2} END{print \"process\", n, int(r/1024), \"MB in use,\", int(s/1024), \"MB on disk\"}" /proc/$p/status; done | sort -k3 -n -r | head -8' || true; }
    load --ramp 60 --duration 150 --out "/tmp/limited-warm-up" >/dev/null
    memory "after the warm-up"; procs
    # One pause of about 4 s, when the server reads memory back from disk, is 1% to 3% of a run of two minutes. Bad settings give 80% or more.
    load --ramp 20 --duration 120 --max-late 5 --out "${LIMITED_OUT:-/tmp/limited-$size-$users}" || result=$?
    memory "at the end"; procs
    [ "$size" != free ] || bash scripts/perf/zz-split.sh || true
    exit "${result:-0}"
    ;;
  free|free-low|pro|default) limit "$1" ;;
  *) sed -n '2,10p' "$0" >&2; exit 2 ;;
esac
