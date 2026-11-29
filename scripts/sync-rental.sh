#!/usr/bin/env bash
# Pull newly finished R2 build IDs and compact summary JSONs from `rental` (a few KB),
# update src/lib/{catalog,depth,ladder}.json, commit/push, and deploy to https://neuron-lens.com.
#
#   scripts/sync-rental.sh            sync any new builds and deploy
#   scripts/sync-rental.sh --dry-run  sync and check/build without committing or deploying
set -euo pipefail
cd "$(dirname "$0")/.."

HOST="${RENTAL_HOST:-rental}"
REMOTE_SUMMARY="${REMOTE_SUMMARY:-/workspace/neuron-lens/data/summary}"
LOCAL_SUMMARY="${LOCAL_SUMMARY:-$HOME/Work/neuron-lens/data/summary}"
PYTHON="${PYTHON:-$HOME/.venv/bin/python}"
dry_run=0
[[ "${1:-}" == "--dry-run" ]] && dry_run=1

mkdir -p "$LOCAL_SUMMARY"
# Pull r2_builds.json and compact per-model summaries needed by bands.py (no large files)
rsync -az --include='r2_builds.json' --include='release_*.json' --include='causal_lens_*.json' \
  --include='reads_at_firings_*.json' --include='media_tables_*.json' --exclude='*' \
  "$HOST:$REMOTE_SUMMARY/" "$LOCAL_SUMMARY/"

if [[ ! -f "$LOCAL_SUMMARY/r2_builds.json" ]]; then
  echo "sync-rental: no r2_builds.json on $HOST yet"
  exit 0
fi

# Merge any new or changed build IDs into src/lib/catalog.json and list what changed
changed=$(node -e '
  const fs = require("fs");
  const catPath = "src/lib/catalog.json";
  const cat = JSON.parse(fs.readFileSync(catPath, "utf8"));
  const remote = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const diff = [];
  for (const [model, build] of Object.entries(remote)) {
    if (cat.builds[model] !== build) {
      cat.builds[model] = build;
      diff.push(model);
    }
  }
  if (diff.length) fs.writeFileSync(catPath, JSON.stringify(cat, null, 2) + "\n");
  console.log(diff.join(" "));
' "$LOCAL_SUMMARY/r2_builds.json")

if [[ -z "$changed" ]]; then
  echo "sync-rental: catalog.json is already up to date with $HOST"
  exit 0
fi

echo "sync-rental: new R2 builds: $changed"
# shellcheck disable=SC2086
"$PYTHON" scripts/neurons/bands.py "$LOCAL_SUMMARY" $changed

if [[ "$dry_run" == 1 ]]; then
  scripts/deploy.sh --dry-run
  exit 0
fi

git add src/lib/catalog.json src/lib/depth.json src/lib/ladder.json
git commit -m "Publish ${changed// /, } from rental R2"
git push origin main
scripts/deploy.sh
