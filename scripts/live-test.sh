#!/usr/bin/env bash
# Run the in-Zotero suite (addon/selftest.js) in a headless Zotero with a fresh,
# throwaway profile and data directory. It never touches the user's profile,
# library, installed plugins or running Zotero, and it writes images only to a
# temporary folder.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEST_ROOT="${ANNOTATION_IMAGES_TEST_ROOT:-$HOME/.local/share/annotation-images-test}"
PROFILE="$TEST_ROOT/profile"
DATA="$TEST_ROOT/data"
REPORT="$TEST_ROOT/report.json"
LOG="$TEST_ROOT/zotero.log"
ID=$(jq -r .applications.zotero.id "$ROOT/addon/manifest.json")
TIMEOUT=120

rm -rf "$TEST_ROOT"
mkdir -p "$PROFILE/extensions" "$DATA"
OUT=$(mktemp -d -t annotation-images-out.XXXXXX)

cat >"$PROFILE/user.js" <<EOF
user_pref("extensions.autoDisableScopes", 0);
user_pref("extensions.startupScanScopes", 15);
user_pref("extensions.zotero.dataDir", "$DATA");
user_pref("extensions.zotero.useDataDir", true);
user_pref("extensions.zotero.automaticScraperUpdates", false);
user_pref("extensions.update.enabled", false);
user_pref("extensions.zoteroOpenOfficeIntegration.skipInstallation", true);
user_pref("extensions.zotero-annotation-images.folders", "{\\"figure:old\\": \\"~/old-figures\\"}");
EOF
# skipInstallation: a fresh profile otherwise runs unopkg, which reinstalls Zotero's
# add-in into the user's real LibreOffice profile (~/.config/libreoffice).
# The folders pref is version 0.2's; the suite checks that startup moves it into the projects pref.

make -C "$ROOT" xpi >/dev/null
cp "$(ls -t "$ROOT"/build/zotero-annotation-images-*.xpi | head -1)" "$PROFILE/extensions/$ID.xpi"

# The suite reads this, deletes it, and writes $REPORT. Its image folders (under $OUT) do not
# exist yet, so the suite also checks that the plugin creates them.
jq -n --arg fixture "$ROOT/tests/fixtures/red-blue.pdf" --arg root "$OUT" --arg report "$REPORT" \
  '{fixture: $fixture, root: $root, report: $report}' >"$DATA/annotation-images-selftest.json"

ZPID=""
cleanup() {
  if [[ -n "$ZPID" ]] && kill -0 "$ZPID" 2>/dev/null; then
    kill "$ZPID"
    for _ in $(seq 1 50); do kill -0 "$ZPID" 2>/dev/null || break; sleep 0.2; done
    kill -0 "$ZPID" 2>/dev/null && kill -9 "$ZPID"
  fi
  rm -rf "$OUT"
}
trap cleanup EXIT

# /usr/bin/zotero is a wrapper script that runs zotero-bin as a child; stop the child by its PID.
zotero -headless -profile "$PROFILE" -datadir "$DATA" -no-remote -purgecaches -ZoteroDebugText >"$LOG" 2>&1 &
WRAPPER=$!
for _ in $(seq 1 50); do
  ZPID=$(pgrep -P "$WRAPPER" -x zotero-bin || true)
  [[ -n "$ZPID" ]] && break
  sleep 0.1
done
echo "headless test Zotero (pid ${ZPID:-?}) in $TEST_ROOT"

for _ in $(seq 1 "$TIMEOUT"); do
  [[ -f "$REPORT" ]] && break
  if ! kill -0 "$WRAPPER" 2>/dev/null; then
    echo "Zotero exited before writing the report; last lines of $LOG:"
    tail -40 "$LOG"
    exit 1
  fi
  sleep 1
done
if [[ ! -f "$REPORT" ]]; then
  echo "no report after ${TIMEOUT}s; Annotation Images lines in $LOG:"
  grep -a "Annotation Images" "$LOG" | tail -20 || true
  exit 1
fi

jq -r '"\(.passed) passed, \(.failed | length) failed",
  (.checks[] | "  \(if .pass then "ok  " else "FAIL" end) \(.name)\(if .detail != "" then "  (\(.detail))" else "" end)")' "$REPORT"
jq -e '.failed | length == 0' "$REPORT" >/dev/null
