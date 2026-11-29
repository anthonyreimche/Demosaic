// Oracle stub for rtengine/imagefloat.h: rt_algo.cc's get_luminance and
// multiply take an Imagefloat. The oracle never calls them; this lets the
// file compile unchanged.
#pragma once

namespace rtengine
{

class Imagefloat
{
public:
    int getWidth() const
    {
        return 0;
    }
    int getHeight() const
    {
        return 0;
    }
    float &r(int, int) const
    {
        static float v = 0.f;
        return v;
    }
    float &g(int, int) const
    {
        return r(0, 0);
    }
    float &b(int, int) const
    {
        return r(0, 0);
    }
};

}
