// Excerpts of RawTherapee 5.13 rtengine/color.cc, copied verbatim: the three
// look-up tables the demosaic sources read (Color::init keeps only their
// loops) and Color::RGB2L. GPL-3.0-or-later, as RawTherapee.
#include <cmath>

#include "color.h"

namespace rtengine
{

LUTf Color::cachefy;
LUTf Color::igammatab_24_17;
LUTf Color::gammatab_24_17a;

void Color::init ()
{

    /*******************************************/

    constexpr auto maxindex = 65536;

    cachefy(maxindex, LUT_CLIP_BELOW);

    igammatab_24_17(maxindex, 0);
    gammatab_24_17a(maxindex, LUT_CLIP_ABOVE | LUT_CLIP_BELOW);

    {
        {
            int i = 0;
            int epsmaxint = eps_max;

            for (; i <= epsmaxint; i++)
            {
                cachefy[i] = 327.68 * (kappa * i / MAXVALF);
            }

            for(; i < maxindex; i++)
            {
                cachefy[i] = 327.68 * (116.0 * std::cbrt((double)i / MAXVALF) - 16.0);
            }
        }

        for (int i = 0; i < maxindex; i++) {
            gammatab_24_17a[i] = gamma24_17(i / 65535.0);
        }

        for (int i = 0; i < maxindex; i++) {
            igammatab_24_17[i] = 65535.0 * igamma24_17 (i / 65535.0);
        }
    }
}

void Color::RGB2L(const float *R, const float *G, const float *B, float *L, const float wp[3][3], int width)
{

#if defined(__SSE2__) || defined(RT_SIMDE)
    const vfloat maxvalfv = F2V(MAXVALF);
    const vfloat rmv = F2V(wp[1][0]);
    const vfloat gmv = F2V(wp[1][1]);
    const vfloat bmv = F2V(wp[1][2]);
#endif
    int i = 0;

#if defined(__SSE2__) || defined(RT_SIMDE)
    for(; i < width - 3; i+=4) {
        const vfloat rv = LVFU(R[i]);
        const vfloat gv = LVFU(G[i]);
        const vfloat bv = LVFU(B[i]);
        const vfloat yv = rmv * rv + gmv * gv + bmv * bv;

        if (_mm_movemask_ps((vfloat)vorm(vmaskf_gt(yv, maxvalfv), vmaskf_lt(yv, ZEROV)))) {
            // take slower code path for all 4 pixels if one of the values is > MAXVALF. Still faster than non SSE2 version
            for(int k = 0; k < 4; ++k) {
                float y = yv[k];
                L[i + k] = computeXYZ2LabY(y);
            }
        } else {
            STVFU(L[i], cachefy[yv]);
        }
    }
#endif
    for(; i < width; ++i) {
        const float rv = R[i];
        const float gv = G[i];
        const float bv = B[i];
        float y = wp[1][0] * rv + wp[1][1] * gv + wp[1][2] * bv;

        L[i] = computeXYZ2LabY(y);
    }
}

}
