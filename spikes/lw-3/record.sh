#!/bin/sh
# Hook recorder. Usage: record.sh <dir>
# Saves the payload, then a copy of the transcript as it stands at that moment, so we can measure
# how far the transcript lags behind the hook.
id="$(date +%s.%N)-$$"
cat > "$1/$id.tmp"
mv "$1/$id.tmp" "$1/$id.json"
t="$(sed -n 's/.*"transcript_path":"\([^"]*\)".*/\1/p' "$1/$id.json" | head -1)"
[ -f "$t" ] && cp "$t" "$1/$id.snap"
exit 0
