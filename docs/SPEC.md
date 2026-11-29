# Demosaic: behaviour

Issue anthonyreimche/SafeLight#222. A RAW decoder for Bayer files that demosaics with the method the person picks, ported from RawTherapee 5.13 (GPL-3.0-or-later). Safelight's own decoder demosaics with LibRaw's AHD and offers no choice.

## Methods

Picked in Preferences ▸ Extensions ▸ Demosaic. The choice is global: a decoder is handed no photo, so it can't hold per-photo settings.

| Method | RawTherapee source |
| --- | --- |
| AMaZE (default, RawTherapee's default) | `amaze_demosaic_RT.cc` |
| RCD | `rcd_demosaic.cc` (the port Pixel Shift Merge ships) |
| LMMSE, with 0 to 6 enhancement steps (default 2) | `lmmse_demosaic.cc` |
| VNG4 | `vng4_demosaic_RT.cc` |
| AMaZE + VNG4 | `dual_demosaic_RT.cc`: AMaZE on detail, VNG4 on flat areas |
| RCD + VNG4 | the same with RCD on detail |

The two dual methods split the image by a contrast mask (`rt_algo.cc buildBlendMask`): luminance L from the demosaiced detail image, a local contrast per pixel, a blend factor from the contrast threshold, blurred (gaussian, sigma 2). The threshold is 0 to 100 (default 20); with Auto threshold on (the default) it is measured from the flattest tile of the image, as RawTherapee does. Threshold 0 with Auto off is the detail method alone.

Each port follows RawTherapee's scalar code path (no SSE). It is checked against RawTherapee's own C++ functions, built from the 5.13 sources with a stub harness (`test/oracle`), on synthetic mosaics: same input, same output to float rounding.

RawTherapee's x86 and ARM releases run its SSE2 path instead, which gives the same RCD, VNG4 and LMMSE but a different AMaZE: its Nyquist vote reads the diagonal neighbours one pixel pair to the left on some rows, where the scalar code reads the ones the geometry names, and a few colour-difference steps round in another order. The dual methods' mask also differs slightly (an approximate square root). The scalar path is the algorithm as written, so it is the one ported.

## Files it reads

Every RAW format Safelight imports, from cameras with a three-colour 2x2 Bayer filter array.

- `accepts` turns down a Fujifilm RAF whose header names an X-Trans body (the model list RAW Denoise uses), so those files keep Safelight's decoder, previews and cache exactly as without the extension.
- `decode` answers null (Safelight's decoder reads the file, and remembers this decoder can't) for anything LibRaw reports without a three-colour RGBG 2x2 pattern: X-Trans bodies the list missed, Foveon, four-colour (CYGM) sensors, monochrome and linear DNGs, sRAW. Also for a file this LibRaw build can't open, and for a frame past 64 MP (the float RGBA output alone would pass 1 GB).

## The mosaic

LibRaw (libraw-wasm 1.6.0, shipped in `dist/libraw`) opens the file as Safelight's own decode does but with no interpolation, raw colour, unit multipliers, highlight clip, no flip and 16 bits. Its output is the sensor's samples with LibRaw's own black levels (per channel and DNG patterns), linearization, white level and adjust_maximum applied, each at its colour filter position, so the levels are exactly those of Safelight's decode. libraw-wasm encodes the output as Rec. 709; it is linearized with the same table Safelight uses (dcraw's inverse of gamma 0.45, slope 4.5).

Before demosaicing, the samples are scaled as RawTherapee scales its raw data: by RawTherapee's automatic pre-demosaic white balance (`rawimage.cc get_colorsCoeff`, its default), normalized to the largest multiplier. After demosaicing, the image is taken to the as-shot balance.

## Output (what Safelight asks of a RAW decode)

As Pixel Shift Merge's: linear Rec. 709 at D65, `kind: "linear"`, the visible area, `oriented: false`. White balanced at the request's as-shot multipliers (else the camera's own; daylight when the file has none), dcraw's highlight blend where clipped (Safelight's decode uses highlight mode 2), then the camera matrix LibRaw uses with the camera's white balance (the file's `cmatrix` when it has one, else `rgb_cam`), scaled so the least amplified channel saturates at 1. A Fujifilm DR mode's exposure bias is made up for and reported, as Safelight's decode does. `asShotMultipliers` reports the multipliers used. Apart from the demosaic, the image matches Safelight's own decode of the file.

Reduced requests (`fullSize` false and a target at most half the frame: grid thumbnails) are LibRaw's half size: each 2x2 block's red, mean green and blue, no demosaic, as Safelight's decode does for them.

## Options

| Option | Default |
| --- | --- |
| Method: AMaZE, RCD, LMMSE, VNG4, AMaZE + VNG4, RCD + VNG4 | AMaZE |
| LMMSE enhancement steps, 0 to 6 (LMMSE only) | 2 |
| Auto threshold (dual methods only) | on |
| Contrast threshold, 0 to 100 (dual methods, Auto off) | 20 |

The decoder's `version` carries a signature of the options that change the output for the chosen method, so a change re-decodes open photos and the RAW cache files the new decode apart. A slider's steps re-register the decoder once it rests (400 ms).

## Decoder order

On first start, for the Bayer RAW formats (every RAW format but X3F, Foveon only, and ARQ, four samples a pixel):

- a format with no order gets `[demosaic, libraw]`;
- a format whose order puts Safelight's decoder first is left as it is: the person chose it;
- any other format that doesn't list this decoder gets it just ahead of Safelight's: decoders already ahead (Pixel Shift Merge's, say) stay ahead.

Once only: a person who moves it back keeps it there.

## Cost

One decode: one LibRaw open of the whole file (it is copied once), LibRaw's unpack and scaling without its demosaic, then the demosaic off the page in workers of the extension's own, each taking a band of rows with enough overlap that the result is the same as one pass over the whole image. A failure that may pass (a worker that didn't start, memory running out, a file that couldn't be read) is thrown as transient; an abort ends the workers at once.
