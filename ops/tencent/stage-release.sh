#!/usr/bin/env bash
set -euo pipefail
umask 077
commit=${1:-}
sha256=${2:-}
if [[ $# != 2 || ! $commit =~ ^[a-f0-9]{40}$ || ! $sha256 =~ ^[a-f0-9]{64}$ ]]; then
  printf 'Expected a full commit and SHA-256 digest.\n' >&2
  exit 2
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/memora-stage.XXXXXX")
incoming=
cleanup() {
  rm -rf -- "$work"
  if [[ -n $incoming ]]; then sudo -n rm -rf -- "$incoming"; fi
}
trap cleanup EXIT
tee "$work/release.tar" >/dev/null
calculated=$(sha256sum < "$work/release.tar")
if [[ ${calculated%% *} != "$sha256" ]]; then
  printf 'Release digest did not match; nothing was installed.\n' >&2
  exit 1
fi
if [[ $(git get-tar-commit-id < "$work/release.tar") != "$commit" ]]; then
  printf 'Release archive is not from the requested commit.\n' >&2
  exit 1
fi

releases=/srv/memora/releases
release=$releases/$commit
runtime=/opt/memora/node/bin/node
verify() (
  cd "$1"
  sudo -n -u memora "$runtime" --input-type=module -e 'await import("./src/server.js");'
)
check_existing() {
  if [[ -L $release || ! -f $release/.memora-release || $(<"$release/.memora-release") != "$commit $sha256" ]]; then
    printf 'A directory already exists for this commit without a matching receipt. Nothing was replaced.\n' >&2
    exit 1
  fi
  verify "$release"
  printf 'Already staged and verified: %s\n' "$commit"
}
if [[ -e $release || -L $release ]]; then
  check_existing
  exit 0
fi

mkdir "$work/app"
tar -xf "$work/release.tar" --no-same-owner --no-same-permissions -C "$work/app"
npm=$(command -v npm)
(cd "$work/app" && PATH="${runtime%/*}:$PATH" "$npm" ci --omit=dev --no-audit --no-fund)

# Verify in the release filesystem as the actual service account before publishing.
incoming=$(sudo -n mktemp -d "$releases/.incoming-${commit:0:12}.XXXXXX")
sudo -n cp -R -- "$work/app/." "$incoming/"
printf '%s %s\n' "$commit" "$sha256" | sudo -n tee "$incoming/.memora-release" >/dev/null
sudo -n chmod -R u=rwX,go=rX "$incoming"
verify "$incoming"
sudo -n mv -T -n -- "$incoming" "$release"
if [[ -e $incoming ]]; then
  check_existing
else
  incoming=
  printf 'Staged and verified: %s; no service or site configuration changed.\n' "$commit"
fi
