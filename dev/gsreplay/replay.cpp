// gsreplay <recording> [repeat]: draws recorded frames (PS2X_GS_RECORD) and prints the speed and a hash of local memory after each frame
#include "runtime/gs/gs_cpu_backend.h"
#include "runtime/gs/ps2_gs_memory.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
enum Kind : uint32_t { Submit, LoadClut, BeginTransfer, UploadImage, TextureFlush, ClearFramebuffer, WriteVram, CaptureFrame };
int main(int argc, char **argv)
{
    std::FILE *f = std::fopen(argv[1], "rb"); if (!f) return 1;
    std::vector<uint8_t> file; _fseeki64(f, 0, SEEK_END); file.resize(_ftelli64(f)); std::rewind(f); if (std::fread(file.data(), 1, file.size(), f) != file.size()) return 1; std::fclose(f);
    const int repeat = argc > 2 ? std::atoi(argv[2]) : 3; const bool verbose = std::getenv("VERBOSE") != nullptr; const char *dump = std::getenv("DUMP");
    std::vector<uint8_t> vram(GSMem::MEMORY_SIZE); double best = 1e9; uint64_t hash = 0; size_t prims = 0, frames = 0, commands = 0;
    for (int pass = 0; pass < repeat + 1; ++pass) // the first pass hashes, the others measure
    {
        const bool hashing = pass == 0; GSCpuBackend gs; std::memcpy(vram.data(), file.data(), vram.size()); gs.SetAsync(true); gs.Initialize(vram.data(), static_cast<uint32_t>(vram.size()));
        size_t at = vram.size(); std::array<uint16_t, 512> clut; std::array<uint32_t, 2> cbp;
        const auto take = [&](auto &v) { std::memcpy(&v, &file[at], sizeof v); at += sizeof v; }; take(clut); take(cbp); gs.RestorePalette(clut, cbp);
        const auto start = std::chrono::steady_clock::now(); if (hashing) hash = 14695981039346656037ull;
        while (at < file.size())
        {
            uint32_t kind; take(kind); if (hashing) ++commands;
            switch (kind)
            {
            case Submit: { const auto &b = *reinterpret_cast<const GSPrimitiveBatch *>(&file[at]); alignas(16) GSPrimitiveBatch c; std::memcpy(&c, &b, sizeof c); at += sizeof c; gs.Submit(c); if (hashing) ++prims; break; }
            case LoadClut: { GSTex0Reg t; GSTexClutReg c; take(t); take(c); gs.LoadClut(t, c); break; }
            case BeginTransfer: { GSTransferCommand t; take(t); gs.BeginTransfer(t); break; }
            case UploadImage: { uint32_t n; take(n); gs.UploadImage(&file[at], n); at += n; break; }
            case TextureFlush: gs.TextureFlush(); break;
            case ClearFramebuffer: { GSContext c; uint32_t v; take(c); take(v); gs.ClearFramebuffer(c, v); break; }
            case WriteVram: { uint32_t a[6]; take(a); gs.WriteVram(a[0], a[1], a[2], a[3], a[4], a[5]); break; }
            case CaptureFrame:
                if (hashing) { gs.Sync(GSSyncReason::DebugReadback); ++frames; for (size_t i = 0; i < vram.size(); i += 8) { uint64_t w; std::memcpy(&w, &vram[i], 8); hash = (hash ^ w) * 1099511628211ull; hash ^= hash >> 29; } if (verbose) std::printf("frame %zu %016llx\n", frames, (unsigned long long)hash); }
                break;
            default: std::printf("bad command %u at %zx\n", kind, at); return 2;
            }
        }
        gs.Sync(GSSyncReason::DebugReadback); const double t = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count(); if (!hashing && t < best) best = t;
    }
    if (dump) { std::FILE *o = std::fopen(dump, "wb"); std::fwrite(vram.data(), 1, vram.size(), o); std::fclose(o); }
    std::printf("vblanks=%zu commands=%zu primitives=%zu hash=%016llx best=%.1f ms (%.2f ms per vblank, %.0f ns per primitive)\n", frames, commands, prims, (unsigned long long)hash, best * 1e3, best * 1e3 / frames, best * 1e9 / prims);
}
