#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
label=app.chancetheory.school-sync
base="$HOME/Library/Application Support/Life OS School Sync"
inbox="$HOME/Life OS Course Inbox"
planning="$HOME/Downloads/School/Planning"
plist="$HOME/Library/LaunchAgents/$label.plist"
[[ -x /usr/local/bin/node ]] || { echo 'Install Node 22+ at /usr/local/bin/node first.'; exit 1; }
mkdir -p "$base" "$inbox" "$planning" "$HOME/Library/LaunchAgents"
[[ ! -L "$base" && ! -L "$inbox" ]] || exit 1
chmod 700 "$base" "$inbox"
/usr/bin/swiftc sync/PDFText.swift -o "$base/PDFText.next"
install -m 600 sync/office_text.py "$base/office_text.py"
mv "$base/PDFText.next" "$base/PDFText"
/usr/bin/swiftc sync/SchoolSync.swift -o "$base/SchoolSync.next"
node_modules/.bin/esbuild sync/run.ts --tsconfig=tsconfig.server.json --platform=node --bundle --outfile="$base/collector.next.cjs"
if launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1; then
  launchctl bootout "gui/$(id -u)/$label"
fi
mv "$base/collector.next.cjs" "$base/collector.cjs"
mv "$base/SchoolSync.next" "$base/SchoolSync"
if [[ ! -f "$base/courses.json" ]]; then echo '{"bindings":{},"aliases":{}}' > "$base/courses.json"; fi
cat > "$planning/Connect Life OS Sources.command" <<'LAUNCH'
#!/bin/zsh
"$HOME/Library/Application Support/Life OS School Sync/SchoolSync" setup && {
  /usr/bin/open "$HOME/Life OS Course Inbox"
  /usr/bin/open 'https://chancetheory.app/academics?device=1'
}
LAUNCH
chmod 700 "$planning/Connect Life OS Sources.command"
cat > "$planning/Refresh Life OS.command" <<'LAUNCH'
#!/bin/zsh
exec "$HOME/Library/Application Support/Life OS School Sync/SchoolSync"
LAUNCH
chmod 700 "$planning/Refresh Life OS.command"
python3 - "$base" "$label" "$plist" <<'PY'
import sys,plistlib
base,label,path=sys.argv[1:]
with open(path,"wb") as f:
    plistlib.dump(dict(Label=label,ProgramArguments=[base+"/SchoolSync"],RunAtLoad=True,
        StartInterval=14400,ProcessType="Background",StandardOutPath=base+"/status.log",
        StandardErrorPath=base+"/errors.log"),f)
PY
plutil -lint "$plist"
"$base/SchoolSync"
launchctl bootstrap "gui/$(id -u)" "$plist"
echo 'School sync installed. Open Connect Life OS Sources in School/Planning for personal API access.'
