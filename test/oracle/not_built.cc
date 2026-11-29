// dual_demosaic_RT names the X-Trans demosaicers in branches the oracle never
// takes (isBayer is always true). Their sources are not compiled, so these
// definitions only satisfy the linker and stop the run if ever reached.
#include <cstdio>
#include <cstdlib>

#include "rawimagesource.h"

namespace rtengine
{

void RawImageSource::xtrans_interpolate(const int, const bool, size_t, bool)
{
    std::fprintf(stderr, "rt-oracle: xtrans_interpolate is not built\n");
    std::abort();
}

void RawImageSource::fast_xtrans_interpolate_blend(const float* const *, const array2D<float> &, array2D<float> &, array2D<float> &, array2D<float> &)
{
    std::fprintf(stderr, "rt-oracle: fast_xtrans_interpolate_blend is not built\n");
    std::abort();
}

}
