#!/usr/bin/env bash
# cg-rate.sh A.txt B.txt -> CPU % of one core, throttled share and memory per container between two snapshots
join -1 2 -2 2 <(sort -k2 "$1") <(sort -k2 "$2") | awk '{dt=$11-$2; du=$12-$3; dp=$13-$4; dth=$14-$5; dtu=$15-$6;
  printf "%-12s window=%5.0fs cpu=%6.3f%% throttled_periods=%5.1f%% throttled=%6.2fs mem=%5.1fMiB anon=%5.1fMiB\n", $1, dt, du/1e4/dt, (dp>0?dth/dp*100:0), dtu/1e6, $16/1048576, $18/1048576}'
