// Oracle stub for rtgui/options.h: the chunk sizes only steer OpenMP
// scheduling, which the oracle does not build, so they never change output.
#pragma once

#include <cstddef>

class Options
{
public:
    std::size_t chunkSizeAMAZE = 2;
    std::size_t chunkSizeRCD = 2;
    std::size_t chunkSizeXT = 2;
    bool measure = false;
};

class App
{
public:
    static App &get()
    {
        static App app;
        return app;
    }

    const Options &options() const
    {
        return opts;
    }

private:
    Options opts;
};
