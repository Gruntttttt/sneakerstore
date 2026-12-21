#!/usr/bin/env bash
# Exercise the real manifest parser, worker, verify.sh and rollback path without a VPS.
set -euo pipefail
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export SS_PROJECT=ci_drill SS_APP_DIR="$sandbox" SS_DETACH=setsid
export SS_DEPLOY_DIR="$sandbox/runs" SS_RUNTIME_DIR="$sandbox/runtime" SS_LOCK_DIR="$sandbox"
export SS_DOCKER_ROOT="$sandbox" SS_SKIP_PULL=1 SS_SKIP_CLEANUP=1
export SS_GUARD_LATCH="$sandbox/guard" PATH="$sandbox:$PATH"
export SS_MAINTENANCE_FLAG="$sandbox/maintenance-enabled"
cp infra/zhost/{deploy,lib,verify,watchdog}.sh "$sandbox/"
cd "$sandbox"

# No registry, Docker daemon, network, production paths or real backups in this drill.
cat > backup.sh <<'SH'
#!/usr/bin/env bash
echo fixture-backup
SH
cat > preflight.sh <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> preflight-calls
[[ "$1" != --update || ! -f block-update ]] || exit 1
[[ "$1" != --start || ! -f block-start ]]
SH
cat > stat <<'SH'
#!/usr/bin/env bash
if [[ "$*" == "-c %u:%a $SS_MAINTENANCE_FLAG" && "$(/usr/bin/stat -c '%a' "$SS_MAINTENANCE_FLAG")" == 600 ]]; then
  echo '0:600'
else
  exec /usr/bin/stat "$@"
fi
SH
cat > docker <<'SH'
#!/usr/bin/env bash
set -eu
case "$1" in
  ps)
    if [[ "$*" == *-deploy-migrate-* ]]; then
      [[ ! -f migration-running ]] || echo fixture-live-migration
    else
      echo fixture-postgres
    fi ;;
  inspect) echo fixture-base-image ;;
  image)
    if [[ "$*" == *'{{.Id}}'* ]]; then
      echo fixture-base-image
    elif [[ -f cold-digest && ! -f warmed && "$*" == *"$(cat cold-digest)"* ]]; then
      exit 1
    fi ;;
  pull)
    [[ ! -f fail-pull ]] || exit 1
    touch warmed ;;
  exec) exit 0 ;;
  compose)
    while [[ "$1" != -f ]]; do
      if [[ "$1" == --env-file ]]; then manifest=$2; fi
      shift
    done
    shift 2
    version=$(sed -n 's/^APP_VERSION=//p' "$manifest")
    case "$*" in
      'config --quiet') ;;
      'config --services') echo backend ;;
      'config --images '*) echo fixture-base-image ;;
      'stop -t 15 frontend backend')
        echo paused > active
        touch did-pause
        if [[ -f interrupt-worker ]]; then
          newest=$(ls -t "$SS_DEPLOY_DIR"/*.pid | head -1)
          kill -KILL "$(cat "$newest")"
        fi ;;
      'ps --status running -q backend frontend') ;;
      *'run --rm '*' migrate') [[ "$version" != migration-error ]] ;;
      'up '*postgres) ;;
      'up '*backend' frontend')
        echo "$version" > active
        [[ "$version" != startup-error ]] ;;
      'up '*gateway)
        echo "$version" > active
        [[ "$version" != startup-error ]] ;;
      *) echo "unexpected compose arguments: $*" >&2; exit 2 ;;
    esac ;;
  *) exit 2 ;;
esac
SH
cat > curl <<'SH'
#!/usr/bin/env bash
set -eu
body= headers=
while (( $# > 1 )); do
  case "$1" in
    -o) body=$2 ;;
    -D) headers=$2 ;;
  esac
  shift
done
version=$(cat active)
[[ -z "$headers" ]] || echo "X-Cache: BYPASS" > "$headers"
reply() { case "$1" in
  */healthz) echo ok ;;
  */api/health)
    if [[ "$version" == bad-db ]]; then echo '{"database":"down"}'; else echo '{"database":"up"}'; fi ;;
  */api/health/live|*/frontend-health) printf '{"version":"%s"}' "$version" ;;
  */api/products*) echo '{"products":[{}]}' ;;
  */api/storefront/filters) echo '{"brands":[{"id":"abc"}]}' ;;
  */products) echo '<main>abc</main>' ;;
  */robots.txt) echo 'User-agent: *' ;;
  */)
    if [[ "$version" == bad-web ]]; then echo 'Application error'; else echo '<main><a href="/products/shoe"></a></main>'; fi ;;
  *) exit 2 ;;
esac; }
if [[ -n "$body" ]]; then reply "$1" > "$body"; echo 200
else reply "$1"; fi
SH
chmod +x deploy.sh verify.sh watchdog.sh docker curl backup.sh preflight.sh stat

deploy() {
  local digest
  digest=$(printf '%s' "$1" | sha256sum | cut -d ' ' -f1)
  if [[ -e "$SS_MAINTENANCE_FLAG" && "$1" != cached-retry ]]; then
    printf '%s\n' "$digest" > cold-digest
    rm -f warmed
  fi
  ./deploy.sh --manifest-stdin <<EOF
BACKEND_IMAGE=ghcr.io/gruntttttt/sneakerstore-backend@sha256:$digest
FRONTEND_IMAGE=ghcr.io/gruntttttt/sneakerstore-frontend@sha256:$digest
MIGRATE_IMAGE=ghcr.io/gruntttttt/sneakerstore-backend-migrate@sha256:$digest
APP_VERSION=$1
EOF
}

deploy first
deploy stable
[[ $(cat active) == stable ]]
grep -Fxq APP_VERSION=first release.prev.env
echo "PASS: successful deployment records the previous version"

for failure in migration-error startup-error bad-db bad-web; do
  if deploy "$failure" > result.log 2>&1; then
    echo "Unexpected success: $failure" >&2
    exit 1
  fi
  cat result.log
  if [[ "$failure" == migration-error ]]; then
    grep -q 'app NOT switched' result.log
  else
    grep -q 'running release restored and verified' result.log
  fi
  [[ $(cat active) == stable ]]
  grep -Fxq APP_VERSION=stable release.env
  grep -Fxq APP_VERSION=first release.prev.env
  echo "PASS: $failure returned failure and preserved the stable version"
done

install -m 0600 /dev/null "$SS_MAINTENANCE_FLAG"
deploy maintenance-good
[[ $(cat active) == maintenance-good ]]
grep -Fxq APP_VERSION=stable release.prev.env
echo "PASS: maintenance publishes the verified release and retains the previous version"

for failure in migration-error bad-db pull-error; do
  if [[ "$failure" == pull-error ]]; then
    touch fail-pull
    export SS_SKIP_PULL=0
  fi
  if deploy "$failure" >result.log 2>&1; then
    echo "Unexpected maintenance success: $failure" >&2
    exit 1
  fi
  rm -f fail-pull
  export SS_SKIP_PULL=1
  if [[ $(cat active) != maintenance-good || -d "$SS_DEPLOY_DIR/maintenance.pending" ]] ||
     ! grep -Fxq APP_VERSION=maintenance-good release.env ||
     ! grep -Fxq APP_VERSION=stable release.prev.env ||
     ! grep -Fq 'maintenance recovery restored and verified' result.log; then
    cat result.log
    echo "Maintenance recovery assertion failed: $failure" >&2
    exit 1
  fi
  echo "PASS: maintenance $failure restored the previous running version"
done

touch interrupt-worker
if deploy interrupted >result.log 2>&1; then
  echo "Unexpected interruption success" >&2
  exit 1
fi
rm -f interrupt-worker
[[ $(cat active) == paused && -d "$SS_DEPLOY_DIR/maintenance.pending" ]]
touch "$SS_GUARD_LATCH"
if ./watchdog.sh; then exit 1; fi
rm -f "$SS_GUARD_LATCH"
touch migration-running
if ./watchdog.sh; then exit 1; fi
rm -f migration-running
touch block-start
if ./watchdog.sh; then exit 1; fi
rm -f block-start
[[ $(cat active) == paused && -d "$SS_DEPLOY_DIR/maintenance.pending" ]]
./watchdog.sh
[[ $(cat active) == maintenance-good && ! -d "$SS_DEPLOY_DIR/maintenance.pending" ]]
echo "PASS: watchdog restored interrupted deployment only after all recovery gates passed"

rm -f did-pause warmed cold-digest
deploy cached-retry
[[ $(cat active) == cached-retry && ! -e did-pause ]]
echo "PASS: cached maintenance activation skips the download pause"

touch block-update
if deploy cold-preflight-blocked >result.log 2>&1; then
  echo "Unexpected deploy below the cold-pull gate" >&2
  exit 1
fi
[[ $(cat active) == cached-retry && ! -e did-pause && ! -d "$SS_DEPLOY_DIR/maintenance.pending" ]]
echo "PASS: an uncached release below the cold-pull gate leaves the running release untouched"
