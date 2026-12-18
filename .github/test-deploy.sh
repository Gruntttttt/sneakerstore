#!/usr/bin/env bash
# Exercise the real manifest parser, worker, verify.sh and rollback path without a VPS.
set -euo pipefail
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export SS_PROJECT=ci_drill SS_APP_DIR="$sandbox" SS_DETACH=setsid
export SS_DEPLOY_DIR="$sandbox/runs" SS_RUNTIME_DIR="$sandbox/runtime" SS_LOCK_DIR="$sandbox"
export SS_DOCKER_ROOT="$sandbox" SS_SKIP_PULL=1 SS_SKIP_CLEANUP=1
export SS_GUARD_LATCH="$sandbox/guard" PATH="$sandbox:$PATH"
cp infra/zhost/{deploy,lib,verify}.sh "$sandbox/"
cd "$sandbox"

# No registry, Docker daemon, network, production paths or real backups in this drill.
cat > backup.sh <<'SH'
#!/usr/bin/env bash
echo fixture-backup
SH
cat > docker <<'SH'
#!/usr/bin/env bash
set -eu
case "$1" in
  ps) echo fixture-postgres ;;
  image|exec) exit 0 ;;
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
      *'run --rm '*' migrate') [[ "$version" != migration-error ]] ;;
      'up '*postgres) ;;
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
while (( $# > 1 )); do
  case "$1" in
    -o) body=$2 ;;
    -D) headers=$2 ;;
  esac
  shift
done
version=$(cat active)
echo "X-Cache: BYPASS" > "$headers"
case "$1" in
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
esac > "$body"
echo 200
SH
chmod +x deploy.sh verify.sh docker curl backup.sh

deploy() {
  local digest
  digest=$(printf '%s' "$1" | sha256sum | cut -d ' ' -f1)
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
