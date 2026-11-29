// Oracle stub for rtengine/procparams.h: the method enums and names are those
// of RawTherapee 5.13 (procparams.h / procparams.cc); everything else is gone.
#pragma once

#include <vector>

#include "rtengine.h"

namespace rtengine
{
namespace procparams
{

struct ColorManagementParams {
    Glib::ustring workingProfile = "ProPhoto";
};

struct RAWParams {
    struct BayerSensor {
        enum class Method {
            AMAZE,
            AMAZEBILINEAR,
            AMAZEVNG4,
            RCD,
            RCDBILINEAR,
            RCDVNG4,
            DCB,
            DCBBILINEAR,
            DCBVNG4,
            LMMSE,
            IGV,
            AHD,
            EAHD,
            HPHD,
            VNG4,
            FAST,
            MONO,
            PIXELSHIFT,
            NONE
        };

        Glib::ustring method;
        int dcb_iterations = 2;
        bool dcb_enhance = true;
        int lmmse_iterations = 2;

        static const std::vector<const char *> &getMethodStrings()
        {
            static const std::vector<const char *> method_strings {
                "amaze",
                "amazebilinear",
                "amazevng4",
                "rcd",
                "rcdbilinear",
                "rcdvng4",
                "dcb",
                "dcbbilinear",
                "dcbvng4",
                "lmmse",
                "igv",
                "ahd",
                "eahd",
                "hphd",
                "vng4",
                "fast",
                "mono",
                "pixelshift",
                "none"
            };
            return method_strings;
        }

        static Glib::ustring getMethodString(Method method)
        {
            return getMethodStrings()[static_cast<std::size_t>(method)];
        }
    };

    struct XTransSensor {
        enum class Method {
            FOUR_PASS,
            THREE_PASS,
            TWO_PASS,
            ONE_PASS,
            FAST,
            MONO,
            NONE
        };

        Glib::ustring method;

        static const std::vector<const char *> &getMethodStrings()
        {
            static const std::vector<const char *> method_strings {
                "4-pass",
                "3-pass (best)",
                "2-pass",
                "1-pass (medium)",
                "fast",
                "mono",
                "none"
            };
            return method_strings;
        }

        static Glib::ustring getMethodString(Method method)
        {
            return getMethodStrings()[static_cast<std::size_t>(method)];
        }
    };

    BayerSensor bayersensor;
    XTransSensor xtranssensor;
};

}
}
