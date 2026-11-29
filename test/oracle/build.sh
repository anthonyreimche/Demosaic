#!/usr/bin/env bash
# Builds test/oracle/build/rt-oracle.exe from RawTherapee 5.13's own sources.
#
#   RT_SRC=<RawTherapee checkout or source copy>  bash test/oracle/build.sh [--sse]
#
# Without RT_SRC the sources are fetched from GitHub at tag 5.13. Either way
# every file is checked against rt-files.sha256 before it is used.
#
# --sse builds rt-oracle-sse.exe instead: the same sources on RawTherapee's
# SSE2 path, as its x86 releases run them, for comparison only. The fixtures
# come from the scalar build.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
build="$here/build"
stage="$build/rt-5.13/rtengine"
manifest="$here/rt-files.sha256"
tag="5.13"
variant=scalar
if [ "${1:-}" = "--sse" ]; then
    variant=sse
fi

if [ -z "${CXX:-}" ]; then
    if [ -x /c/Strawberry/c/bin/g++ ]; then
        CXX=/c/Strawberry/c/bin/g++
    else
        CXX=g++
    fi
fi

mkdir -p "$stage"

# Only the listed files are staged: a quoted #include looks in the including
# file's own folder first, so RawTherapee's real rawimagesource.h, color.h,
# procparams.h and the like must not sit beside the sources, or they would
# shadow the stubs.
while read -r sum name; do
    [ -z "$name" ] && continue
    target="$stage/$name"
    if [ ! -f "$target" ] || [ "$(sha256sum "$target" | cut -d' ' -f1)" != "$sum" ]; then
        if [ -n "${RT_SRC:-}" ]; then
            cp "$RT_SRC/rtengine/$name" "$target"
        else
            curl -sfL -o "$target" "https://raw.githubusercontent.com/RawTherapee/RawTherapee/$tag/rtengine/$name"
        fi
        got="$(sha256sum "$target" | cut -d' ' -f1)"
        if [ "$got" != "$sum" ]; then
            echo "build.sh: $name does not match RawTherapee $tag (sha256 $got)" >&2
            exit 1
        fi
    fi
done < "$manifest"

# Scalar path only: -U__SSE2__ removes the compiler's own definition, so every
# "#if defined(__SSE2__) || defined(RT_SIMDE)" block drops out (RT_SIMDE is
# never defined). x86-64 still does float maths in SSE registers, one IEEE
# single operation at a time. No OpenMP. No fused multiply-add contraction, no
# fast-math: each C++ operation rounds as written, which a port can reproduce.
flags=(
    -std=gnu++17
    -O2
    -ffp-contract=off
    -fno-fast-math
    -DNDEBUG
    -I"$here/stubs"
)
if [ "$variant" = scalar ]; then
    flags+=(-U__SSE2__)
    obj="$build/obj"
    exe="$build/rt-oracle.exe"
else
    flags+=(-msse2)
    obj="$build/obj-sse"
    exe="$build/rt-oracle-sse.exe"
fi

# RawTherapee's sources are compiled as they are, so their warnings are not ours.
rt_sources=(
    amaze_demosaic_RT.cc
    rcd_demosaic.cc
    vng4_demosaic_RT.cc
    lmmse_demosaic.cc
    dual_demosaic_RT.cc
    demosaic_algos.cc
    bayer_bilinear_demosaic.cc
    rt_algo.cc
    gauss.cc
    boxblur.cc
)
own_sources=(harness.cc color_excerpt.cc not_built.cc)

mkdir -p "$obj"
"$CXX" --version | head -n 1
objects=()
for name in "${rt_sources[@]}"; do
    "$CXX" "${flags[@]}" -I"$stage" -w -c "$stage/$name" -o "$obj/${name%.cc}.o"
    objects+=("$obj/${name%.cc}.o")
done
for name in "${own_sources[@]}"; do
    "$CXX" "${flags[@]}" -isystem "$stage" -Wall -Wextra -Werror -c "$here/$name" -o "$obj/${name%.cc}.o"
    objects+=("$obj/${name%.cc}.o")
done
"$CXX" "${objects[@]}" -static -o "$exe"
echo "built $exe"
