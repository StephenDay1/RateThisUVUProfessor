#!/bin/sh
# Tags the current commit and pushes the tag, which starts the release workflow.
set -e

cd "$(dirname "$0")"

if [ -z "$1" ]; then
  echo "Usage: ./release.sh <version>"
  exit 1
fi

version=$1
manifest_version=$(python3 -c 'import json; print(json.load(open("src/manifest.json"))["version"])')

if [ "$version" != "$manifest_version" ]; then
  echo "Version mismatch: got ${version}, but src/manifest.json is ${manifest_version}"
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "Commit your changes before releasing."
  exit 1
fi

git tag -a "v${version}" -m "Release ${version}"
git push origin "v${version}"
