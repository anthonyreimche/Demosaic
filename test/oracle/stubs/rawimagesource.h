// Oracle stub for rtengine/rawimagesource.h. RawImageSource keeps the data
// members the demosaic sources read, under their RawTherapee names, and the
// declarations (copied from RawTherapee 5.13) of the member functions defined
// in the compiled sources. Everything is public so the harness can set it up.
#pragma once

#include <array>
#include <climits>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <memory>
#include <vector>

#include "array2D.h"
#include "opthelper.h"
#include "procparams.h"
#include "rawimage.h"
#include "rt_math.h"
#include "rtengine.h"

namespace rtengine
{

class RawImageSource
{
public:
    int W = 0, H = 0;
    ProgressListener *plistener = nullptr;
    // RawTherapee sets border to 4 for every Bayer sensor (rawimagesource.cc
    // getImage); amaze_demosaic_RT skips border_interpolate when it is >= 4.
    int border = 4;
    // max(scale_mul) / min(scale_mul) in RawTherapee; AMaZE clips at 1 / initialGain.
    double initialGain = 1.0;
    RawImage *ri = nullptr;
    array2D<float> rawData;
    array2D<float> green;
    array2D<float> red;
    array2D<float> blue;

    unsigned FC(int row, int col) const
    {
        return ri->FC(row, col);
    }
    eSensorType getSensorType() const
    {
        return ri->getSensorType();
    }

    void refinement(int PassCount);

    void nodemosaic(bool bw);
    void vng4_demosaic(const array2D<float> &rawData, array2D<float> &red, array2D<float> &green, array2D<float> &blue);
    void igv_interpolate(int winw, int winh);
    void lmmse_interpolate_omp(int winw, int winh, const array2D<float> &rawData, array2D<float> &red, array2D<float> &green, array2D<float> &blue, int iterations);
    void amaze_demosaic_RT(int winx, int winy, int winw, int winh, const array2D<float> &rawData, array2D<float> &red, array2D<float> &green, array2D<float> &blue, size_t chunkSize = 1, bool measure = false);//Emil's code for AMaZE
    void dual_demosaic_RT(bool isBayer, const procparams::RAWParams &raw, int winw, int winh, const array2D<float> &rawData, array2D<float> &red, array2D<float> &green, array2D<float> &blue, double &contrast, bool autoContrast = false);
    void dcb_demosaic(int iterations, bool dcb_enhance);
    void rcd_demosaic(size_t chunkSize = 1, bool measure = false);
    void border_interpolate(int winw, int winh, int lborders, const array2D<float> &rawData, array2D<float> &red, array2D<float> &green, array2D<float> &blue);
    void dcb_initTileLimits(int &colMin, int &rowMin, int &colMax, int &rowMax, int x0, int y0, int border);
    void fill_raw(float (*cache)[3], int x0, int y0, float** rawData);
    void fill_border(float (*cache)[3], int border, int x0, int y0);
    void copy_to_buffer(float (*image2)[2], float (*image)[3]);
    void dcb_hid(float (*image)[3], int x0, int y0);
    void dcb_color(float (*image)[3], int x0, int y0);
    void dcb_hid2(float (*image)[3], int x0, int y0);
    void dcb_map(float (*image)[3], uint8_t *map, int x0, int y0);
    void dcb_correction(float (*image)[3], uint8_t *map, int x0, int y0);
    void dcb_pp(float (*image)[3], int x0, int y0);
    void dcb_correction2(float (*image)[3], uint8_t *map, int x0, int y0);
    void restore_from_buffer(float (*image)[3], float (*image2)[2]);
    void dcb_refinement(float (*image)[3], uint8_t *map, int x0, int y0);
    void dcb_color_full(float (*image)[3], int x0, int y0, float (*chroma)[2]);
    void xtrans_interpolate (const int passes, const bool useCieLab, size_t chunkSize = 1, bool measure = false);
    void fast_xtrans_interpolate_blend (const float* const * blend, const array2D<float> &rawData, array2D<float> &red, array2D<float> &green, array2D<float> &blue);
    void bayer_bilinear_demosaic(const float *const * blend, const array2D<float> &rawData, array2D<float> &red, array2D<float> &green, array2D<float> &blue);
};

}
