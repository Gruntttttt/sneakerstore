"""Keep only approved audit fields; all raw PTY output stays in WSL."""
import re
import sys
from pathlib import Path

FIELDS = re.compile(
    r"(?:[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]+Z|"
    r"[A-Za-z0-9_.@-]+\.service\s+active\s+running|"
    r"[A-Za-z0-9_.()-]+\s+\d+\s+\d+(?:\.\d+)?|"
    r"(?:ActiveState|LastTriggerUSec|NextElapseUSecRealtime|Result|ExecMainStatus|ExecMainExitTimestamp)="
    r"[A-Za-z0-9 :,.-]+|"
    r"(?:Storage|SystemMaxUse|RuntimeMaxUse|SystemKeepFree|RuntimeKeepFree|SystemMaxFileSize|MaxRetentionSec|MaxFileSec|Compress|shop_logrotate_entries)="
    r"[A-Za-z0-9 %.]+|"
    r"Archived and active journals take up [0-9.]+[A-Za-z]+ in the file system\.|"
    r"(?:daily|weekly|rotate|size|maxage|maxsize|compress|delaycompress|missingok|copytruncate)(?:\s+[0-9A-Za-z]+)?|"
    r"(?:gateway|backend|frontend|postgres)\s+(?:local|json-file|journald|none)\s+[\w<>-]+\s+[\w<>-]+|"
    r"Log segments for (?:gateway|backend|frontend|postgres)|"
    r"Log segment metadata unavailable for (?:gateway|backend|frontend|postgres)|"
    r"docker_log_totals service=(?:gateway|backend|frontend|postgres) files=\d+ rotated=\d+ bytes=\d+|"
    r"journal_boot_coverage boots=\d+ first=[0-9T:Z-]+ last=[0-9T:Z-]+|"
    r"journal_file_totals active=\d+ archived=\d+ bytes=\d+|"
    r"\d+ [0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]+(?:\.\d+)?Z|"
    r"(?:worker_processes|worker_connections|worker_rlimit_nofile|keepalive|keepalive_timeout|proxy_connect_timeout|proxy_read_timeout|gzip|gzip_min_length|gzip_comp_level|limit_req|limit_req_zone|limit_req_status|proxy_cache_valid|proxy_cache_bypass|proxy_no_cache)"
    r"\s+[\w$=:/. -]+;|"
    r"(?:RATE_LIMIT_ENABLED|API_RATE_LIMIT|AUTH_RATE_LIMIT)=(?:true|false|[0-9]+)|"
    r"backend_(?:connection_limit|pool_timeout|connect_timeout)=(?:unset|[0-9]+)|"
    r"backend_pool_metadata=unavailable|"
    r"(?:[a-z_]+|pg_client_idle in transaction(?: \(aborted\))?)\|[0-9A-Za-z.]+\|[0-9A-Za-z]*)"
)


def main():
    source, output = map(Path, sys.argv[1:])
    filtered = []
    for line in source.read_text(errors="replace").splitlines():
        line = line.strip()
        if FIELDS.fullmatch(line):
            filtered.append(line)
    output.write_text("\n".join(filtered) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
