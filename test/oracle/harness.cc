// rt-oracle: runs RawTherapee 5.13's own demosaic functions on a float32
// mosaic so the TypeScript ports can be checked against them.
//
//   rt-oracle <method> <width> <height> <cfa> <in.f32> <out.f32> [params...] [options]
//
// See README.md for methods, parameters and file formats.
#include <cerrno>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "array2D.h"
#include "color.h"
#include "jaggedarray.h"
#include "procparams.h"
#include "rawimagesource.h"
#include "rt_algo.h"
#include "rtgui/options.h"

using rtengine::RawImage;
using rtengine::RawImageSource;
using rtengine::procparams::RAWParams;

namespace
{

[[noreturn]] void fail(const std::string &message)
{
    std::fprintf(stderr, "rt-oracle: %s\n", message.c_str());
    std::exit(2);
}

void usage()
{
    std::fprintf(stderr,
        "usage: rt-oracle <method> <width> <height> <cfa> <in.f32> <out.f32> [params...] [--gain=G] [--prefill=V]\n"
        "  methods: amaze | rcd | vng4 | lmmse <iterations> |\n"
        "           dual-amaze <contrast 0..100> <auto 0|1> | dual-rcd <contrast> <auto> |\n"
        "           blendmask <contrast> <auto>   (in = L plane, out = blend plane) |\n"
        "           rgb2l                         (in = interleaved RGB, out = L plane)\n"
        "  cfa: four digits, colour (0 R, 1 G, 2 B) at the 2x2 positions from the origin, e.g. 0112 = RGGB\n"
        "  --gain=G     RawImageSource::initialGain (AMaZE clips at 1/G); default 1\n"
        "  --prefill=V  value the output planes hold before the method runs (number or nan); default 0\n");
    std::exit(2);
}

int parseInt(const char *text, const char *what)
{
    char *end = nullptr;
    errno = 0;
    const long v = std::strtol(text, &end, 10);
    if (errno || end == text || *end) {
        fail(std::string("bad ") + what + ": " + text);
    }
    return static_cast<int>(v);
}

double parseDouble(const char *text, const char *what)
{
    char *end = nullptr;
    errno = 0;
    const double v = std::strtod(text, &end);
    if (errno || end == text || *end) {
        fail(std::string("bad ") + what + ": " + text);
    }
    return v;
}

std::vector<float> readFloats(const char *path, size_t count)
{
    FILE *f = std::fopen(path, "rb");
    if (!f) {
        fail(std::string("cannot open ") + path);
    }
    std::vector<float> data(count);
    const size_t got = std::fread(data.data(), sizeof(float), count, f);
    const bool extra = std::fgetc(f) != EOF;
    std::fclose(f);
    if (got != count || extra) {
        fail(std::string(path) + ": expected exactly " + std::to_string(count) + " float32 values");
    }
    return data;
}

void writeFloats(const char *path, const std::vector<float> &data)
{
    FILE *f = std::fopen(path, "wb");
    if (!f) {
        fail(std::string("cannot create ") + path);
    }
    if (std::fwrite(data.data(), sizeof(float), data.size(), f) != data.size() || std::fclose(f) != 0) {
        fail(std::string("cannot write ") + path);
    }
}

// dcraw's filter word for a 2x2 pattern, repeated over its 8 rows, then the
// four-colour step dcraw's identify() applies when colours == 3, then
// RawImage::set_prefilters. Returns {filters, prefilters}.
std::pair<unsigned, unsigned> filterWords(const int cfa[4])
{
    unsigned filters = 0;
    for (int row = 0; row < 8; ++row) {
        for (int col = 0; col < 2; ++col) {
            filters |= static_cast<unsigned>(cfa[(row & 1) * 2 + col]) << (2 * (row * 2 + col));
        }
    }
    const unsigned threeColour = filters;
    filters |= ((filters >> 2 & 0x22222222) | (filters << 2 & 0x88888888)) & filters << 1;
    const unsigned prefilters = filters;
    filters &= ~((filters & 0x55555555) << 1);
    if (filters != threeColour) {
        fail("filter word round trip failed");
    }
    int fours = 0;
    for (int i = 0; i < 4; ++i) {
        fours += ((prefilters >> (2 * ((i >> 1) * 2 + (i & 1)))) & 3) == 3;
    }
    if (fours != 1) {
        fail("four-colour filter word does not mark exactly one green");
    }
    return {filters, prefilters};
}

void parseCfa(const char *text, int cfa[4])
{
    if (std::strlen(text) != 4) {
        fail(std::string("cfa must be four digits: ") + text);
    }
    int counts[3] = {0, 0, 0};
    for (int i = 0; i < 4; ++i) {
        const int c = text[i] - '0';
        if (c < 0 || c > 2) {
            fail(std::string("cfa digits must be 0, 1 or 2: ") + text);
        }
        cfa[i] = c;
        ++counts[c];
    }
    const bool diagonalGreens = (cfa[0] == 1 && cfa[3] == 1) || (cfa[1] == 1 && cfa[2] == 1);
    if (counts[0] != 1 || counts[1] != 2 || counts[2] != 1 || !diagonalGreens) {
        fail(std::string("cfa is not a Bayer layout: ") + text);
    }
}

void fillPlane(array2D<float> &plane, float value)
{
    for (int i = 0; i < plane.getHeight(); ++i) {
        for (int j = 0; j < plane.getWidth(); ++j) {
            plane[i][j] = value;
        }
    }
}

std::vector<float> interleave(const RawImageSource &src)
{
    std::vector<float> out(static_cast<size_t>(src.W) * src.H * 3);
    size_t k = 0;
    for (int i = 0; i < src.H; ++i) {
        for (int j = 0; j < src.W; ++j) {
            out[k++] = src.red[i][j];
            out[k++] = src.green[i][j];
            out[k++] = src.blue[i][j];
        }
    }
    return out;
}

void printThreshold(double threshold)
{
    std::printf("{\"threshold\": %.17g}\n", threshold);
}

}

int main(int argc, char **argv)
{
    std::vector<const char *> args;
    double gain = 1.0;
    float prefill = 0.f;
    for (int i = 1; i < argc; ++i) {
        if (std::strncmp(argv[i], "--gain=", 7) == 0) {
            gain = parseDouble(argv[i] + 7, "gain");
        } else if (std::strncmp(argv[i], "--prefill=", 10) == 0) {
            prefill = std::strcmp(argv[i] + 10, "nan") == 0 ? NAN : static_cast<float>(parseDouble(argv[i] + 10, "prefill"));
        } else {
            args.push_back(argv[i]);
        }
    }
    if (args.size() < 6) {
        usage();
    }

    const std::string method = args[0];
    const int width = parseInt(args[1], "width");
    const int height = parseInt(args[2], "height");
    if (width < 8 || height < 8) {
        fail("width and height must be at least 8");
    }
    int cfa[4];
    parseCfa(args[3], cfa);
    const char *inPath = args[4];
    const char *outPath = args[5];
    const std::vector<const char *> params(args.begin() + 6, args.end());
    const size_t pixels = static_cast<size_t>(width) * height;

    auto needParams = [&](size_t n) {
        if (params.size() != n) {
            fail(method + " takes " + std::to_string(n) + " parameter(s)");
        }
    };

    rtengine::Color::init();

    if (method == "rgb2l") {
        needParams(0);
        const std::vector<float> rgb = readFloats(inPath, pixels * 3);
        array2D<float> r(width, height), g(width, height), b(width, height);
        array2D<float> L(width, height);
        for (int i = 0; i < height; ++i) {
            for (int j = 0; j < width; ++j) {
                const size_t k = (static_cast<size_t>(i) * width + j) * 3;
                r[i][j] = rgb[k];
                g[i][j] = rgb[k + 1];
                b[i][j] = rgb[k + 2];
            }
        }
        // The matrix dual_demosaic_RT passes (dual_demosaic_RT.cc).
        const float xyz_rgb[3][3] = {          // XYZ from RGB
                                    { 0.412453, 0.357580, 0.180423 },
                                    { 0.212671, 0.715160, 0.072169 },
                                    { 0.019334, 0.119193, 0.950227 }
                                    };
        for (int i = 0; i < height; ++i) {
            rtengine::Color::RGB2L(r[i], g[i], b[i], L[i], xyz_rgb, width);
        }
        std::vector<float> out(pixels);
        for (int i = 0; i < height; ++i) {
            std::memcpy(&out[static_cast<size_t>(i) * width], L[i], width * sizeof(float));
        }
        writeFloats(outPath, out);
        return 0;
    }

    if (method == "blendmask") {
        needParams(2);
        const double contrast = parseDouble(params[0], "contrast");
        const bool autoContrast = parseInt(params[1], "auto") != 0;
        const std::vector<float> lum = readFloats(inPath, pixels);
        array2D<float> L(width, height);
        for (int i = 0; i < height; ++i) {
            std::memcpy(L[i], &lum[static_cast<size_t>(i) * width], width * sizeof(float));
        }
        rtengine::JaggedArray<float> blend(width, height);
        // The same conversions dual_demosaic_RT makes around buildBlendMask.
        float contrastf = contrast / 100.0;
        rtengine::buildBlendMask(L, blend, width, height, contrastf, autoContrast);
        const double used = contrastf * 100.f;
        std::vector<float> out(pixels);
        for (int i = 0; i < height; ++i) {
            std::memcpy(&out[static_cast<size_t>(i) * width], blend[i], width * sizeof(float));
        }
        writeFloats(outPath, out);
        printThreshold(used);
        return 0;
    }

    const std::vector<float> mosaic = readFloats(inPath, pixels);

    RawImage ri;
    const auto words = filterWords(cfa);
    ri.filters = words.first;
    ri.prefilters = words.second;

    RawImageSource src;
    src.W = width;
    src.H = height;
    src.ri = &ri;
    src.plistener = nullptr;
    src.initialGain = gain;
    src.rawData(width, height);
    for (int i = 0; i < height; ++i) {
        std::memcpy(src.rawData[i], &mosaic[static_cast<size_t>(i) * width], width * sizeof(float));
    }
    src.red(width, height);
    src.green(width, height);
    src.blue(width, height);
    fillPlane(src.red, prefill);
    fillPlane(src.green, prefill);
    fillPlane(src.blue, prefill);

    const Options &options = App::get().options();

    if (method == "amaze") {
        needParams(0);
        src.amaze_demosaic_RT(0, 0, width, height, src.rawData, src.red, src.green, src.blue, options.chunkSizeAMAZE, options.measure);
    } else if (method == "rcd") {
        needParams(0);
        src.rcd_demosaic(options.chunkSizeRCD, options.measure);
    } else if (method == "vng4") {
        needParams(0);
        src.vng4_demosaic(src.rawData, src.red, src.green, src.blue);
    } else if (method == "lmmse") {
        needParams(1);
        const int iterations = parseInt(params[0], "iterations");
        if (iterations < 0 || iterations > 8) {
            fail("lmmse iterations must be 0..8");
        }
        src.lmmse_interpolate_omp(width, height, src.rawData, src.red, src.green, src.blue, iterations);
    } else if (method == "dual-amaze" || method == "dual-rcd") {
        needParams(2);
        double contrast = parseDouble(params[0], "contrast");
        const bool autoContrast = parseInt(params[1], "auto") != 0;
        RAWParams raw;
        raw.bayersensor.method = RAWParams::BayerSensor::getMethodString(
            method == "dual-amaze" ? RAWParams::BayerSensor::Method::AMAZEVNG4 : RAWParams::BayerSensor::Method::RCDVNG4);
        src.dual_demosaic_RT(true, raw, width, height, src.rawData, src.red, src.green, src.blue, contrast, autoContrast);
        writeFloats(outPath, interleave(src));
        printThreshold(contrast);
        return 0;
    } else {
        fail("unknown method " + method);
    }

    writeFloats(outPath, interleave(src));
    return 0;
}
