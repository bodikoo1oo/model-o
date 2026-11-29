#!/bin/sh
# Start the dev server from this repository if nothing is already on port 8080.
ROOT=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
cd "$ROOT"
if curl -sf -o /dev/null --max-time 1 http://127.0.0.1:8080/; then
  exit 0
fi
npm run dev > /tmp/mannk-dev.log 2>&1 &
i=0
while [ "$i" -lt 50 ]; do
  if curl -sf -o /dev/null --max-time 1 http://127.0.0.1:8080/; then
    exit 0
  fi
  i=$((i + 1))
  sleep 0.4
done
exit 1
