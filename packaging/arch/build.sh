#!/bin/sh
# Wraps release/linux-unpacked into release/rivalstudio-<version>-1-x86_64.pkg.tar.zst.
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
[ -x "$root/release/linux-unpacked/rivalstudio" ] || {
  echo "release/linux-unpacked is missing: run 'pnpm run dist:dir' first" >&2
  exit 1
}
# CI builds inside an Arch container without Node and passes the version in.
version=${RIVALSTUDIO_VERSION:-$(node -p "require('$root/package.json').version")}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$root/packaging/arch/PKGBUILD" "$work/"
cd "$work"
RIVALSTUDIO_VERSION=$version RIVALSTUDIO_ROOT=$root PKGDEST="$root/release" PKGEXT=.pkg.tar.zst \
  makepkg --force --nodeps
