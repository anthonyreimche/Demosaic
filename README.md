# Demosaic

A Safelight extension that opens Bayer RAW files with the demosaic method you pick.

A camera's sensor sees each pixel through one colour filter: red, green or blue. Demosaicing works out the other two colours of every pixel from its neighbours, and how it does that decides how fine detail, edges and noise look. Safelight's own decoder uses one method; this extension lets you choose among AMaZE, RCD, LMMSE, VNG4 and two dual methods, ported from the code listed in Credits.

Needs Safelight 3.2.8 or later.

## Methods

| Method | What it's good at |
| --- | --- |
| AMaZE (default) | The most fine detail at low ISO. |
| RCD | Clean, round detail with few artifacts; quicker than AMaZE. |
| LMMSE | High ISO: keeps noise from turning into maze patterns. More enhancement steps smooth more. |
| VNG4 | Soft, with no maze artifacts; good for flat areas and old sensors whose two greens differ. |
| AMaZE + VNG4 | AMaZE on detail, VNG4 on flat areas such as sky, where AMaZE can turn noise into artifacts. |
| RCD + VNG4 | The same with RCD on detail. |

The two-method choices split the photo by its local contrast. With **Auto threshold** on, the threshold is measured from the photo's flattest area; with it off, **Contrast threshold** sets it (0 uses the first method everywhere).

## Using it

The options are in **Preferences ▸ Extensions ▸ Demosaic** and apply to every photo, since a decoder has no per-photo settings. A photo open in Develop is decoded again when you change one, and Safelight's RAW cache keeps each method's decodes apart.

On its first start the extension puts its decoder ahead of Safelight's for the RAW formats in **Preferences ▸ File formats**, except where you've already put Safelight's decoder first. You can move it back at any time; it won't move itself again. Decoders already ahead of Safelight's, such as Pixel Shift Merge's, stay ahead of it.

It reads cameras with an ordinary Bayer filter. Fujifilm X-Trans and SuperCCD files, Sigma Foveon files, four-colour sensors, and monochrome or linear DNGs go to Safelight's own decoder as before, as do frames past 64 megapixels.

Grid thumbnails need no demosaic: like Safelight's own decoder, the extension bins each 2x2 block of the sensor for them.

## Languages

From 1.1.0, on Safelight 3.2.11 or newer, Preferences ▸ Extensions ▸ Demosaic follows Safelight's language: English, French, German, Simplified Chinese and Traditional Chinese. The translations are in `locales/`, keyed by the English text. The method names (AMaZE, RCD, LMMSE, VNG4) stay as they are in every language.

## Accuracy

Each method is a port of the code listed in Credits. It is checked against that code's own C++ functions, built from its source, on test images: the same input gives the same output to float rounding.

The upstream's release builds run a faster variant of the same code. It gives the same RCD, VNG4 and LMMSE, but its AMaZE reads some neighbouring pixels one pixel pair off where the algorithm names them, so its AMaZE differs a little. This extension follows the algorithm as written.

The black level, white level, white balance, colour matrix and highlight handling follow Safelight's own decode of the same file, since LibRaw reads the sensor data for both. So apart from the demosaic, a photo looks as it does without the extension.

## Speed

The demosaic runs in workers off the page, split across your processor's threads: up to eight while you wait on a photo, two for background work such as thumbnails and the cache. The split gives exactly the image one pass would.

## Credits

The demosaic methods are ported from RawTherapee 5.13, GPL-3.0-or-later:

- `amaze_demosaic_RT.cc`: © 2008-2010 Emil Martinec, optimized by Ingo Weyrich.
- `rcd_demosaic.cc`: © 2017-2020 Luis Sanz Rodríguez and Ingo Weyrich.
- `lmmse_demosaic.cc`: L. Zhang and X. Wu's directional LMMSE, adapted by Jacques Desmis and Ingo Weyrich; © 2004-2019 Gábor Horváth.
- `vng4_demosaic_RT.cc`: after dcraw's VNG (Dave Coffin), optimized by Ingo Weyrich.
- `dual_demosaic_RT.cc` and `rt_algo.cc`: © 2017-2018 Ingo Weyrich.
- `gauss.cc`: © 2004-2010 Gábor Horváth.
- `demosaic_algos.cc` (`border_interpolate`) and `rawimage.cc` (the pre-demosaic white balance).

The highlight blend is dcraw's (Dave Coffin), as LibRaw ships it.

Sensor data is read with [LibRaw](https://www.libraw.org/) (LGPL-2.1 or CDDL-1.0) through [libraw-wasm](https://github.com/ybouane/LibRaw-Wasm) (ISC), shipped in `dist/libraw` with their licences (`dist/libraw/NOTICE.md`).

## Development

`npm run check` typechecks, builds and runs the unit tests. `test/oracle` builds the upstream functions (see Credits) into a reference program and makes the test fixtures; see its README.

Licensed under the GNU GPL v3 or later.
