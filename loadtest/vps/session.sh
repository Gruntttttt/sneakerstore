#!/usr/bin/env bash
# WSL entry point. Audit and preparation never execute a k6 workload.
set -euo pipefail
umask 077

repo=$(git rev-parse --show-toplevel)
cd "$repo"
grep -qi microsoft /proc/sys/kernel/osrelease || { echo 'Use Windows WSL.' >&2; exit 1; }

action=${1:?Expected audit, prepare or run}
shift
case "$action" in
    audit)
        : "${P7_VPS_SSH_TARGET:?Set the existing WSL SSH destination}"
        : "${P7_SSH_IDENTITY:?Set the existing WSL SSH identity path}"
        if [[ $# != 2 || ! $1 =~ ^[a-f0-9]{40}$ || ! $2 =~ ^p7-[0-9]{8}-[0-9]{4}$ ]]; then
            echo 'Audit requires the expected full release SHA and the campaign ID to inspect.' >&2
            exit 1
        fi
        out="$HOME/.local/state/sneakerstore/p5-audit"
        mkdir -p "$out"
        stamp="$(date -u +%Y%m%dT%H%M%SZ)-$$"
        if [[ -d "$HOME/.local/state/sneakerstore/p7-runs" ]]; then
            python3 -B loadtest/vps/ledger-audit.py --campaign "$2" | tee "$out/$stamp.$2.ledger.json"
        else
            echo 'Ledger directory unavailable. Preserve any original WSL state.'
        fi
        windows_status=0
        python3 -B loadtest/safety-controller.py --check-windows | tee "$out/$stamp.windows.json" || windows_status=$?
        payload=$(python3 -B -c 'from pathlib import Path; import shlex; print(shlex.quote(Path("infra/zhost/monitoring/p5-pending-audit.sh").read_text()))')
        # Keep PTY output private. The operator sees sudo prompts in the terminal.
        ssh_status=0
        ssh -t -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
            -i "$P7_SSH_IDENTITY" -p 8686 "$P7_VPS_SSH_TARGET" "sudo bash -c $payload" |
            tee "$out/$stamp.private.txt" || ssh_status=$?
        python3 -B loadtest/vps/filter-audit.py "$out/$stamp.private.txt" "$out/$stamp.filtered.txt"
        printf 'Audit filtered: %s/%s.filtered.txt\n' "$out" "$stamp"
        test "$windows_status" = 0 && test "$ssh_status" = 0
        ;;
    prepare|run)
        exec python3 -B loadtest/vps/campaign.py "$action" "$@"
        ;;
    *)
        echo 'Use audit, prepare or run.' >&2
        exit 1
        ;;
esac
