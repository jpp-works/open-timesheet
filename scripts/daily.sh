#!/bin/sh
# Daily Railway job (03:00 UTC): deletes the closed companies, the expired demo copies and
# the old limit counters (before the copy, so that it does not include them) and makes the
# copies of the database and the files. Each step runs even if the previous one fails; at
# the end, it exits with an error if any of them failed.
status=0
pnpm jobs:purge || status=1
pnpm jobs:demo-cleanup || status=1
pnpm jobs:rate-limit-cleanup || status=1
pnpm jobs:backup-database || status=1
pnpm jobs:backup-files || status=1
exit $status
