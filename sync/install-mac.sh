#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
base="$HOME/Library/Application Support/Life OS School Sync"
inbox="$HOME/Life OS Course Inbox"
planning="$HOME/Downloads/School/Planning"
[[ -x /usr/local/bin/node ]] || { echo 'Install Node 22+ at /usr/local/bin/node first.'; exit 1; }
mkdir -p "$base" "$inbox" "$planning"
[[ ! -L "$base" && ! -L "$inbox" ]] || exit 1
chmod 700 "$base" "$inbox"
/usr/bin/swiftc sync/PDFText.swift -o "$base/PDFText.next"
install -m 600 sync/office_text.py "$base/office_text.py"
mv "$base/PDFText.next" "$base/PDFText"
node_modules/.bin/esbuild sync/run.ts --tsconfig=tsconfig.server.json --platform=node --bundle --outfile="$base/collector.next.cjs"
mv "$base/collector.next.cjs" "$base/collector.cjs"
if [[ ! -f "$base/courses.json" ]]; then echo '{"aliases":{}}' > "$base/courses.json"; fi
cat > "$planning/Refresh Life OS.command" <<'LAUNCH'
#!/bin/zsh
exec /usr/local/bin/node "$HOME/Library/Application Support/Life OS School Sync/collector.cjs"
LAUNCH
chmod 700 "$planning/Refresh Life OS.command"
"$planning/Refresh Life OS.command"
