// Oracle stub for rtengine/color.h: the Color members the demosaic sources
// use, copied verbatim from RawTherapee 5.13 color.h. The full header pulls in
// lcms2 and glibmm. The tables are filled by color_excerpt.cc.
#pragma once

#include <array>

#include "rt_math.h"
#include "LUT.h"
#include "sleef.h"

namespace rtengine
{

class Color
{
public:
    constexpr static double eps = 216.0 / 24389.0; //0.008856
    constexpr static double eps_max = MAXVALD * eps; //580.40756;
    constexpr static double kappa = 24389.0 / 27.0; //903.29630;
    constexpr static double kappaInv = 27.0 / 24389.0;
    constexpr static double epsilonExpInv3 = 6.0 / 29.0;

    constexpr static float epsf = eps;
    constexpr static float kappaf = kappa;
    constexpr static float kappaInvf = kappaInv;
    constexpr static float epsilonExpInv3f = epsilonExpInv3;

    static LUTf cachefy;

    static LUTf igammatab_24_17;
    static LUTf gammatab_24_17a;

    static void init ();

    static inline float computeXYZ2LabY(float f)
    {
        if (f < 0.f) {
            return 327.68f * (kappa * f / MAXVALF);
        } else if (f > 65535.f) {
            return 327.68f * (116.f * xcbrtf(f / MAXVALF) - 16.f);
        } else {
            return cachefy[f];
        }
    }

    static float rgbLuminance(float r, float g, float b, const double workingspace[3][3])
    {
        return static_cast<double>(r) * workingspace[1][0] + static_cast<double>(g) * workingspace[1][1] + static_cast<double>(b) * workingspace[1][2];
    }

    static void RGB2L(const float *R, const float *G, const float *B, float *L, const float wp[3][3], int width);

    static inline double gamma24_17     (double x)
    {
        return x <= 0.001867 ? x * 17.0 : 1.044445 * exp(log(x) / 2.4) - 0.044445;
    }

    static inline double igamma24_17    (double x)
    {
        return x <= 0.031746 ? x / 17.0 : exp(log((x + 0.044445) / 1.044445) * 2.4);
    }
};

}
