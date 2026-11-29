// Oracle stub for rtengine/iccstore.h: only for rt_algo.cc's get_luminance,
// which the oracle never calls.
#pragma once

#include "rtengine.h"

namespace rtengine
{

typedef const double(*TMatrix)[3];

class ICCStore
{
public:
    static ICCStore *getInstance()
    {
        static ICCStore store;
        return &store;
    }

    TMatrix workingSpaceMatrix(const Glib::ustring &) const
    {
        static const double identity[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
        return identity;
    }
};

}
