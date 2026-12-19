#!/usr/bin/env bash
set -euo pipefail
[[ "${T16_P04_CONTAINER:-}" == sneakerstore-t16-p04-test ]]
cat >> /evidence/mock-alerts.log
