#!/usr/bin/env bash
# A release is explicit. Never trigger this script on a master push.
set -euo pipefail
cd "$(dirname "$0")/.."
repo=positron48/budget
version="${1:?Use android/release.sh MAJOR.MINOR.PATCH notes.md}"
notes="${2:?Release notes file required}"
[[ "$version" =~ ^[1-9][0-9]?\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$ && -s "$notes" ]]
tag=android-v"$version"
head=$(git rev-parse HEAD)
[[ -z $(git status --porcelain --untracked-files=no) ]] || { echo 'Commit changes before release';exit 1; }
if git rev-parse --verify "refs/tags/$tag" >/dev/null 2>&1; then
  [[ $(git rev-list -1 "$tag") == "$head" ]] || { echo "Tag does not match HEAD";exit 1; }
else
  git tag "$tag" "$head"
fi
git push origin "refs/tags/$tag"
run=
for attempt in {1..30}; do
  run=$(gh api "repos/$repo/actions/runs?event=push&head_sha=$head&per_page=50" \
    --jq ".workflow_runs[] | select(.path==\".github/workflows/android.yml\" and .head_branch==\"$tag\") | .id" | head -1)
  [[ -n "$run" ]] && break
  sleep 5
done
[[ -n "$run" ]] || { echo "No Android CI run for $tag";exit 1; }
gh run watch "$run" --repo "$repo" --interval 12 --exit-status
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
gh run download "$run" --repo "$repo" -n budget-unsigned -D "$work"
input="$work/app-release-unsigned.apk"
badge=$("$ANDROID_HOME/build-tools/34.0.0/aapt" dump badging "$input")
[[ $badge == "package: name='tech.positroid.budget' "* && $badge == *"versionName='$version' "* ]]
mkdir -p dist
apk="dist/budget-$version.apk"
android/sign.sh "$input" "$apk"
gh release create "$tag" "$apk" "$apk.sha256" --repo "$repo" --verify-tag --latest=false \
  --title "Копилка $version · Android" --notes-file "$notes"
gh release download "$tag" --repo "$repo" --pattern "budget-$version.apk" -D "$work"
cmp "$apk" "$work/budget-$version.apk"
