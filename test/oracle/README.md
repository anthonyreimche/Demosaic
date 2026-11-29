# RawTherapee demosaic oracle

`rt-oracle` runs RawTherapee 5.13's own demosaic functions, compiled from its sources, on a float32 mosaic. The ports in `src/demosaic` are checked against what it gives: `make-fixtures.mjs` runs it on synthetic scenes and stores the results in `test/fixtures`, and `test/support/fixtures.ts` loads them for vitest.

## Rebuild

```sh
bash test/oracle/build.sh                 # test/oracle/build/rt-oracle.exe
node test/oracle/make-fixtures.mjs        # test/fixtures/*.f32.gz + index.json
```

`build.sh` stages the RawTherapee files listed in `rt-files.sha256` into `build/rt-5.13/rtengine/`: copied from `$RT_SRC/rtengine/` when `RT_SRC` names a RawTherapee 5.13 source tree, otherwise fetched from `raw.githubusercontent.com/RawTherapee/RawTherapee/5.13/`. Every file must match its SHA-256 or the build stops. The compiler is `$CXX`, else Strawberry Perl's MinGW `g++` (13.2.0) at `/c/Strawberry/c/bin/g++`, else `g++`. The executable is linked statically, so it runs without the compiler's DLLs on `PATH`.

`make-fixtures.mjs` checks the oracle before writing anything (see Sanity checks) and is deterministic: two runs write byte-identical files. It names any file in `test/fixtures` that its plan no longer writes; delete those by hand.

`bash test/oracle/build.sh --sse` builds `build/rt-oracle-sse.exe` from the same files on RawTherapee's SSE2 path, for comparison only (see Scalar and SSE2).

`build/` is scratch output and is ignored by git.

## CLI

```
rt-oracle <method> <width> <height> <cfa> <in.f32> <out.f32> [params...] [--gain=G] [--prefill=V]
```

| Method | Params | In | Out | Stdout |
| --- | --- | --- | --- | --- |
| `amaze` | | mosaic | RGB | |
| `rcd` | | mosaic | RGB | |
| `vng4` | | mosaic | RGB | |
| `lmmse` | iterations 0..8 | mosaic | RGB | |
| `dual-amaze` | contrast 0..100, auto 0/1 | mosaic | RGB | `{"threshold": x}` |
| `dual-rcd` | contrast 0..100, auto 0/1 | mosaic | RGB | `{"threshold": x}` |
| `blendmask` | contrast 0..100, auto 0/1 | L plane | blend plane | `{"threshold": x}` |
| `rgb2l` | | RGB | L plane | |

- `cfa`: four digits, the colour (0 red, 1 green, 2 blue) at the 2x2 positions from the image origin, row-major: `0112` RGGB, `1021` GRBG, `1201` GBRG, `2110` BGGR. Anything but those four is refused.
- Files are raw little-endian float32, row-major; RGB is interleaved. Mosaic values are in RawTherapee's raw scale, 65535 at white.
- `threshold` is the contrast threshold (0..100) that was used: the one given, or the one Auto measured (0 when Auto finds no usable tile, which makes the result the detail method alone).
- `--gain=G` sets `RawImageSource::initialGain` (default 1). In RawTherapee it is max(scale_mul) / min(scale_mul), the ratio of the pre-demosaic white balance multipliers, and AMaZE treats values above 65535 / G as clipped (and above 0.8 of that as near clip). Only AMaZE reads it.
- `--prefill=V` fills the output planes with V (a number or `nan`) before the method runs; the default 0 is what a fresh `array2D` holds.
- `blendmask` makes the same double/float conversions `dual_demosaic_RT` makes around `buildBlendMask` (`float contrastf = contrast / 100.0`, reported `contrastf * 100.f`). `rgb2l` is `Color::RGB2L` with the XYZ matrix `dual_demosaic_RT` passes.

## What is compiled

Verbatim, unchanged (pinned in `rt-files.sha256`):

- `amaze_demosaic_RT.cc` (`amaze_demosaic_RT`), `rcd_demosaic.cc` (`rcd_demosaic`), `vng4_demosaic_RT.cc` (`vng4_demosaic`), `lmmse_demosaic.cc` (`lmmse_interpolate_omp`, `refinement`), `dual_demosaic_RT.cc` (`dual_demosaic_RT`)
- `demosaic_algos.cc` (`border_interpolate`, and `igv_interpolate`, DCB and `nodemosaic`, which the methods only name as fallbacks), `bayer_bilinear_demosaic.cc` (named by `dual_demosaic_RT`)
- `rt_algo.cc` (`buildBlendMask` and its helpers `calcContrastThreshold`, `tileAverage`, `tileVariance`, `calcBlendFactor`), `gauss.cc` (`gaussianBlur`), `boxblur.cc` (named by `gauss.cc`)
- Headers: `array2D.h`, `jaggedarray.h`, `noncopyable.h`, `LUT.h`, `rt_math.h`, `sleef.h`, `opthelper.h`, `median.h`, `gauss.h`, `boxblur.h`, `rt_algo.h`, `coord.h`, `StopWatch.h`, `mytime.h`; `helpersse2.h` and `sleefsseavx.h` for the `--sse` build only.

Copied verbatim into a smaller file, because the full files pull in lcms2 and glibmm:

- `color_excerpt.cc`: from `color.cc`, `Color::RGB2L` whole, and from `Color::init` only the loops that fill the three tables the methods read (`cachefy` for L; `gammatab_24_17a` and `igammatab_24_17` for LMMSE), with their `LUT` sizes and clip flags.
- `stubs/color.h`: from `color.h`, the constants (`eps`, `eps_max`, `kappa`, …), `computeXYZ2LabY`, `gamma24_17`, `igamma24_17`, `rgbLuminance` (working-space overload) and the declarations of the above.
- `stubs/rawimage.h`: `RawImage`'s filter accessors (`FC`, `ISRED`, `ISGREEN`, `ISBLUE`, the X-Trans ones) from `rawimage.h`.
- `stubs/rawimagesource.h`: the declarations of the `RawImageSource` members defined in the compiled files, from `rawimagesource.h`.
- `stubs/procparams.h`: the Bayer and X-Trans `Method` enums and their name lists from `procparams.h`/`procparams.cc`.

## Stubs (plumbing only; nothing here touches a pixel value)

| Stub | Why |
| --- | --- |
| `stubs/rawimagesource.h` | `RawImageSource` with only what the compiled files use, under RawTherapee's names: `W`, `H`, `ri`, `plistener` (always null), `rawData`, `red`, `green`, `blue`, `border` (4, as RawTherapee sets it for every Bayer sensor), `initialGain`, `FC()` → `ri->FC()`. All public, no base class, no virtuals. |
| `stubs/rawimage.h` | `RawImage` holding the dcraw filter words. The harness builds `filters` from the 2x2 `cfa`, applies dcraw `identify()`'s four-colour step (second green becomes 3) and then `RawImage::set_prefilters()`, so `prefilters` (which VNG4 reads) and `filters` (which `FC` reads) are what RawTherapee would hold. Sensor type is always Bayer. |
| `stubs/rtengine.h` | `eSensorType`, `ProgressListener` (never called), and `Glib::ustring` as a `std::string` with a no-op `compose` for progress strings. |
| `stubs/rtgui/multilangmgr.h` | `M("…")` returns its key. |
| `stubs/rtgui/options.h` | `App::get().options()` with `chunkSizeAMAZE`, `chunkSizeRCD`, `chunkSizeXT` (OpenMP scheduling only) and `measure = false`. |
| `stubs/procparams.h` | `RAWParams` with the Bayer method names `dual_demosaic_RT` compares, and `ColorManagementParams` for `rt_algo.cc`'s file-scope `icm`. |
| `stubs/imagefloat.h`, `stubs/iccstore.h` | Let `rt_algo.cc` compile unchanged: its `get_luminance` and `multiply` take an `Imagefloat` and the ICC store; the oracle never calls them. |
| `stubs/simde_helper.h` | Empty, with `SIMDE_VERSION_CHECK` defined to 0 so `rt_algo.cc`'s `#if` parses. |
| `not_built.cc` | `xtrans_interpolate` and `fast_xtrans_interpolate_blend`: `dual_demosaic_RT` names them in its X-Trans branches, never taken here; they abort if reached. |

`build.sh` stages only the listed files because a quoted `#include` searches the including file's own folder first: RawTherapee's real `rawimagesource.h`, `color.h` or `procparams.h` beside the sources would shadow the stubs.

## Compiler flags

`-std=gnu++17 -O2 -ffp-contract=off -fno-fast-math -U__SSE2__ -DNDEBUG`, no `-fopenmp`, linked `-static`.

- `-U__SSE2__` removes the compiler's own definition, so every `#if defined(__SSE2__) || defined(RT_SIMDE)` block drops out and the scalar `#else` code (or the scalar tail loop) runs. `RT_SIMDE` is never defined. x86-64 still does float maths in SSE registers (`__SSE2_MATH__` stays), one IEEE single operation at a time, with no x87 extended precision.
- `-ffp-contract=off`, no fast-math: no fused multiply-add and no reassociation, so every C++ operation rounds as written and a port can reproduce it.
- No OpenMP: one thread, every `#pragma omp` ignored, tiles processed in raster order. This matters for AMaZE and RCD (see below): with several threads RawTherapee's own result in a few rows depends on which tile a thread did before.
- `-DNDEBUG` as RawTherapee's release builds. A build with assertions on gives identical fixtures and no assertion fires; so does `-O0`.
- RawTherapee's files are compiled with `-w` (their warnings are not ours); the oracle's own files with `-Wall -Wextra -Werror`.

## Fixtures

`test/fixtures/index.json` lists the scenes (size, `cfa`, mosaic file, description) and the fixtures (scene, id, method, params, options, channels, file, the input file when it is not the mosaic, threshold). Each `.f32.gz` is gzip of float32 little-endian values stored as four byte planes (every value's byte 0, then byte 1, 2, 3), which roughly halves the size of image data; `readFixtureFile` in `test/support/fixtures.ts` decodes it.

## Sanity checks (run by make-fixtures.mjs)

- A constant grey (12345) mosaic, RGGB and GBRG, 301x263, comes back grey from every method: exactly from AMaZE, VNG4 and both dual methods; RCD within 0.082 (its 1/65536 scaling); LMMSE within 0.002 (0, 2 steps) and 1.5 (6 steps) inside its outer 10 px (see below).
- A linear gradient, 12 px in from the borders: RCD within 0.12 of the exact gradient, VNG4 and LMMSE 0 within 0.012, LMMSE 2 and 6 within 0.8 and 2.2, the dual methods within 2.8; AMaZE is a few units low in red and blue with scattered pixels up to 63 (0.1% of white).
- `dual-amaze 0 0` and `dual-rcd 0 0` equal `amaze` and `rcd` bit for bit, and report threshold 0.
- Every method writes every output pixel: NaN-prefilled and zero-prefilled outputs are identical.

## What the methods expect and leave

- **Value range.** Input is RawTherapee's raw scale, 65535 at white. Outputs are clamped at 0 but not above: every method overshoots past 65535 near clipped highlights (up to about 90000 here).
- **AMaZE** divides by 65535 and treats values above 1 / `initialGain` as clipped (0.8 / `initialGain` as near clip). It pads each tile with 16 mirrored pixels and fills the whole image itself: it calls `border_interpolate` only when `RawImageSource::border` < 4, and RawTherapee sets it to 4 for every Bayer sensor, so it never does.
- **RCD** divides by 65536 and clips its input to 0..1 (`LIM01`), so anything above 65536 is lost. It calls `border_interpolate(W, H, 9)` itself: its outer 9 px are that function's 3x3 same-colour averages, not RCD.
- **VNG4** calls `border_interpolate(W, H, 3)` itself. It reads dcraw's four-colour filter word (`prefilters`, second green = 3), not `FC`.
- **LMMSE** pads the image with 10 px of zeros and calls no border fill, so its outer 10 px are wrong (a flat grey of 12345 comes back as 7900 to 21165 there with 2 steps). It maps the input through `gammatab_24_17a` (clipped 0..65535, linearly interpolated) unless iterations is 0, writes the sensor's own sample at each site as `CLIP(raw)` (so those are capped at 65535), and maps back with `igammatab_24_17`. Iterations 1 to 4 run iterations − 1 median passes; 5 and 6 run 3 and then iterations − 4 `refinement` passes on the output planes.
- **Dual methods.** `contrast == 0` with Auto off runs the detail method alone. Otherwise L comes from `Color::RGB2L` (LUT `cachefy`, linear interpolation), the blend mask from `buildBlendMask` (blend 1 = detail method, 0 = VNG4), and the result is `intp(blend, detail, vng4)`. Auto ignores the contrast passed in. It looks for an 80 px tile on the 80 px grid with mean L in 2000..20000 and tile variance (sum of squared deviations / (n · mean)) in 0.5..1; failing that, 40 px tiles every 10 px with variance up to 8; failing that it uses 0. `calcContrastThreshold` returns (c + 1) / 100 for the first c in 1..99 that passes, else 1.01, so Auto gives 2 to 101, never 1. `composite` finds its tile on the first pass, `small-gbrg` on the second.
- **Every output pixel is written** by every method (NaN-prefilled and zero-prefilled outputs match), and nothing depends on uninitialised heap memory: with `malloc` wrapped to fill every block with `0xFF` (NaN) all 25 fixtures come out byte-identical.
- **Buffers carried from one tile to the next.** AMaZE and RCD allocate their working buffers once and reuse them for every tile without clearing. In the last row of tiles a few output values read a buffer row the current tile did not compute, so they hold what the previous tile (in raster order) left there; on the first tile that is calloc's zero. On `composite`, randomising mosaic rows 0..99 changed RCD's blue at green sites on row 251 (H − 10) by up to 2.1, and AMaZE's blue on row 255 (H − 6) by up to 0.02; nothing else outside the changed rows' reach moved, and columns are not affected the same way. A port that runs tiles independently, or in bands on several workers, will differ from the fixtures there unless it carries those buffers over the same way. Single-tile scenes (the `small-*` ones) are not affected.

## Scalar and SSE2

The fixtures follow the scalar path, as the spec asks. RawTherapee's x86 releases run the SSE2 path (and its ARM builds the same code through SIMDe), and for AMaZE the two differ a lot. On these fixtures (`rt-oracle-sse.exe` against the scalar results):

| Method | Largest difference | Values that differ |
| --- | --- | --- |
| AMaZE, and both AMaZE dual fixtures | 2945 to 15540 | 39 to 59% |
| RCD, VNG4, LMMSE (0, 2, 6), rgb2l | 0 | none |
| RCD + VNG4 | 19 to 40 | 34 to 42% |
| blend mask | 0.03 | nearly all |

Bisecting AMaZE's 20 SSE blocks one at a time: the Nyquist majority vote (the `nyquist2` loop) makes the large differences. Its SSE loop runs over whole rows, and on rows where the tested pixels sit at odd columns its diagonal neighbours are read one pixel pair to the left of the scalar loop's (which match the geometry). The vertical/horizontal colour-difference block adds up to about 1000, from `vintpf(a, b, c)` = a·(b − c) + c against the scalar a·b + (1 − a)·c, rounding differently near the `arthresh` and clip comparisons. The blend mask differs because SSE `calcBlendFactor` uses `_mm_rsqrt_ps` (an approximation) and the gaussian blur has its own SSE variant; that is all the RCD + VNG4 difference is.
