// Oracle stub for rtengine/rtengine.h: only the names the compiled demosaic
// sources reach for. Nothing here touches pixel values.
#pragma once

#include <string>
#include <utility>

namespace Glib
{
// The demosaic sources only build progress strings with ustring::compose, and
// only when a progress listener is set (never, in the oracle).
class ustring : public std::string
{
public:
    using std::string::string;
    ustring() = default;
    ustring(const std::string &s) : std::string(s) {}

    template<typename... Args>
    static ustring compose(const ustring &format, Args &&...)
    {
        return format;
    }
};
}

namespace rtengine
{

enum eSensorType {
    ST_NONE,
    ST_BAYER,
    ST_FUJI_XTRANS,
    ST_FOVEON
};

class ProgressListener
{
public:
    virtual ~ProgressListener() = default;
    virtual void setProgressStr(const Glib::ustring &str) = 0;
    virtual void setProgress(double p) = 0;
};

}
