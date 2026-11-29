// Oracle stub for rtengine/rawimage.h. The colour filter accessors are copied
// from RawTherapee 5.13 rawimage.h; the class holds only the dcraw filter
// words they read.
#pragma once

#include "rtengine.h"

namespace rtengine
{

class RawImage
{
public:
    // filters is the three-colour word RawImageSource::FC reads; prefilters is
    // dcraw's four-colour word (second green = 3) that vng4_demosaic reads.
    unsigned filters = 0;
    unsigned prefilters = 0;
    char xtrans[6][6] = {};

    unsigned get_filters() const
    {
        return filters;
    }
    void set_filters(unsigned f)
    {
        filters = f;
    }
    eSensorType getSensorType() const
    {
        return ST_BAYER;
    }
    int get_colors() const
    {
        return 3;
    }
    bool isBayer() const
    {
        return true;
    }

    bool ISRED(unsigned row, unsigned col) const
    {
        return ((filters >> ((((row) << 1 & 14) + ((col) & 1)) << 1) & 3) == 0);
    }
    bool ISGREEN(unsigned row, unsigned col) const
    {
        return ((filters >> ((((row) << 1 & 14) + ((col) & 1)) << 1) & 3) == 1);
    }
    bool ISBLUE(unsigned row, unsigned col) const
    {
        return ((filters >> ((((row) << 1 & 14) + ((col) & 1)) << 1) & 3) == 2);
    }
    unsigned FC(unsigned row, unsigned col) const
    {
        return (filters >> ((((row) << 1 & 14) + ((col) & 1)) << 1) & 3);
    }
    bool ISXTRANSRED(unsigned row, unsigned col) const
    {
        return ((xtrans[(row) % 6][(col) % 6]) == 0);
    }
    bool ISXTRANSGREEN(unsigned row, unsigned col) const
    {
        return ((xtrans[(row) % 6][(col) % 6]) == 1);
    }
    bool ISXTRANSBLUE(unsigned row, unsigned col) const
    {
        return ((xtrans[(row) % 6][(col) % 6]) == 2);
    }
    unsigned XTRANSFC(unsigned row, unsigned col) const
    {
        return (xtrans[(row) % 6][(col) % 6]);
    }
};

}
