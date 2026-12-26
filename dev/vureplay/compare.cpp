// compare <recording>: runs every recorded VU1 call translated and interpreted, and reports where they differ
#include "runtime/ps2_vu1.h"
#include "runtime/ps2_memory.h"
#include "runtime/gs/gs_frontend.h"
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <tuple>
#include <cstdlib>
#include <map>
#include <memory>
#include <string>
#include <vector>
struct Side { VU1State s; std::vector<uint8_t> data, packets; uint64_t cycles; double seconds = 0; };
int main(int argc, char **argv)
{
    auto memory = std::make_unique<PS2Memory>(); auto gs = std::make_unique<GS>(); if (!memory->initialize()) return 2;
    std::vector<uint8_t> *sink = nullptr; memory->setGifPacketCallback([&](const uint8_t *d, uint32_t n) { if (sink) { sink->insert(sink->end(), (uint8_t *)&n, (uint8_t *)&n + 4); sink->insert(sink->end(), d, d + n); } });
    std::unique_ptr<VU1Interpreter> vu[2] = {std::make_unique<VU1Interpreter>(), std::make_unique<VU1Interpreter>()}; vu[0]->setNativeEnabled(false);
    for (int file = 1; file < argc; ++file)
    {
        std::FILE *f = std::fopen(argv[file], "rb"); if (!f) return 1;
        uint32_t h[4]; VU1State st; std::vector<uint8_t> code(PS2_VU1_CODE_SIZE), data(PS2_VU1_DATA_SIZE), prev; size_t n = 0, same = 0; double t[2]{}; uint64_t cyc[2]{}; std::map<std::string, int> kinds; int shown = 0; size_t ignoredTotal = 0;
        for (; std::fread(h, sizeof(h), 1, f) == 1 && std::fread(&st, sizeof(st), 1, f) == 1 && std::fread(code.data(), code.size(), 1, f) == 1 && std::fread(data.data(), data.size(), 1, f) == 1; ++n)
        {
            if (prev != code) { for (uint32_t a = 0; a < PS2_VU1_CODE_SIZE; a += 4) { uint32_t w; std::memcpy(&w, &code[a], 4); memory->write32(0x11008000u + a, w); } prev = code; }
            Side r[2];
            for (int k = 0; k < 2; ++k)
            {
                std::memcpy(memory->getVU1Data(), data.data(), data.size()); vu[k]->state() = st; const uint64_t c0 = vu[k]->state().cycles; (void)c0; sink = &r[k].packets; r[k].packets.reserve(1 << 17);
                static uint64_t last[2]; const auto b = std::chrono::steady_clock::now();
                if (h[0] == 0) vu[k]->execute(memory->getVU1Code(), PS2_VU1_CODE_SIZE, memory->getVU1Data(), PS2_VU1_DATA_SIZE, *gs, memory.get(), h[1], h[2], h[3], 65536);
                else vu[k]->resume(memory->getVU1Code(), PS2_VU1_CODE_SIZE, memory->getVU1Data(), PS2_VU1_DATA_SIZE, *gs, memory.get(), h[2], h[3], 65536);
                t[k] += std::chrono::duration<double>(std::chrono::steady_clock::now() - b).count();
                r[k].s = vu[k]->state(); r[k].cycles = r[k].s.cycles - last[k]; last[k] = r[k].s.cycles; cyc[k] += r[k].cycles; r[k].data.assign(memory->getVU1Data(), memory->getVU1Data() + PS2_VU1_DATA_SIZE);
            }
            size_t ignored = 0;
            if (r[0].packets.size() == r[1].packets.size())
                for (size_t at = 0; at < r[0].packets.size();) // packets, then GIF tags; ST in PACKED mode uses three words
                {
                    uint32_t size; std::memcpy(&size, &r[0].packets[at], 4); at += 4; const size_t end = at + size;
                    while (at + 16 <= end)
                    {
                        uint64_t tag, regs; std::memcpy(&tag, &r[0].packets[at], 8); std::memcpy(&regs, &r[0].packets[at + 8], 8); at += 16;
                        const uint32_t loops = tag & 0x7FFF, format = (tag >> 58) & 3, count = (tag >> 60) ? (tag >> 60) : 16;
                        if (format != 0) { at += format == 1 ? ((loops * count + 1) & ~1u) * 8 : loops * 16; continue; }
                        for (uint32_t i = 0; i < loops; ++i) for (uint32_t j = 0; j < count; ++j, at += 16)
                            if (((regs >> (4 * j)) & 15) == 2 && at + 16 <= end && std::memcmp(&r[0].packets[at + 12], &r[1].packets[at + 12], 4)) { ++ignored; std::memcpy(&r[1].packets[at + 12], &r[0].packets[at + 12], 4); }
                    }
                    at = end;
                }
            ignoredTotal += ignored;
            std::string d; const VU1State &a = r[0].s, &b = r[1].s; char x[200];
            auto put = [&](const char *k, const std::string &detail) { ++kinds[k]; d += std::string(" ") + k + detail; };
            for (int i = 0; i < 32; ++i) for (int c = 0; c < 4; ++c) if (std::memcmp(&a.vf[i][c], &b.vf[i][c], 4)) { std::snprintf(x, sizeof x, "[%d%c %.9g %.9g]", i, "xyzw"[c], a.vf[i][c], b.vf[i][c]); put("vf", x); }
            for (int i = 0; i < 16; ++i) if (a.vi[i] != b.vi[i]) { std::snprintf(x, sizeof x, "[%d %x %x]", i, a.vi[i], b.vi[i]); put("vi", x); }
            if (std::memcmp(a.acc, b.acc, 16)) put("acc", ""); if (std::memcmp(&a.q, &b.q, 4)) put("q", ""); if (std::memcmp(&a.i, &b.i, 4)) put("i", ""); if (a.pc != b.pc) put("pc", "");
            if ((a.mac ^ b.mac) & 0xF0FF) put("mac", ""); if (a.clip != b.clip) put("clip", ""); if (r[0].cycles != r[1].cycles) { std::snprintf(x, sizeof x, "[%llu %llu]", (unsigned long long)r[0].cycles, (unsigned long long)r[1].cycles); put("cycles", x); }
            if (r[0].data != r[1].data) { size_t q = 0; while (r[0].data[q] == r[1].data[q]) ++q; size_t m = 0; for (size_t z = 0; z < r[0].data.size(); z += 4) m += std::memcmp(&r[0].data[z], &r[1].data[z], 4) != 0; std::snprintf(x, sizeof x, "[first %zx, %zu words]", q, m); put("data", x); }
            if (r[0].packets != r[1].packets) { size_t q = 0, e = std::min(r[0].packets.size(), r[1].packets.size()); while (q < e && r[0].packets[q] == r[1].packets[q]) ++q; std::snprintf(x, sizeof x, "[at %zx, sizes %zx %zx]", q, r[0].packets.size(), r[1].packets.size()); put("packets", x); }
            if (std::getenv("DETAIL")) for (auto [p, q, name] : {std::tuple{&r[0].packets, &r[1].packets, "packet"}, std::tuple{&r[0].data, &r[1].data, "data"}}) { int m = 0; for (size_t z = 0; z + 4 <= std::min(p->size(), q->size()); z += 4) if (std::memcmp(&(*p)[z], &(*q)[z], 4) && m++ < 100000) { uint32_t u, v; float fu, fv; std::memcpy(&u, &(*p)[z], 4); std::memcpy(&v, &(*q)[z], 4); std::memcpy(&fu, &u, 4); std::memcpy(&fv, &v, 4); std::printf("  %s %zx: %08x %08x (%.9g %.9g)\n", name, z, u, v, fu, fv); } if (m) std::printf("  %s words differing: %d\n", name, m); }
            if (const char *dump = std::getenv("DUMP"); dump && n == std::strtoul(dump, nullptr, 0)) for (size_t at = 0, base = 0; at + 4 <= r[0].packets.size(); at = base) { uint32_t size; std::memcpy(&size, &r[0].packets[at], 4); base = at + 4 + size; std::printf("packet of %x bytes\n", size); for (size_t z = 0; z < size && z < 0x600; z += 16) { uint32_t w[8]; std::memcpy(w, &r[0].packets[at + 4 + z], 16); std::memcpy(w + 4, &r[1].packets[at + 4 + z], 16); std::printf("%4zx: %08x %08x %08x %08x %s", z, w[0], w[1], w[2], w[3], std::memcmp(w, w + 4, 16) ? "" : "\n"); if (std::memcmp(w, w + 4, 16)) std::printf("| %08x %08x %08x %08x\n", w[4], w[5], w[6], w[7]); } }
            if (d.empty()) ++same; else if (shown++ < 4000) std::printf("call %zu pc=%x:%.400s\n", n, h[1], d.c_str());
        }
        std::fclose(f);
        std::printf("%s: %zu of %zu calls identical; interpreter %.1f ms, translated %.1f ms (%.1fx); cycles %llu %llu;", argv[file], same, n, t[0] * 1e3, t[1] * 1e3, t[0] / t[1], (unsigned long long)cyc[0], (unsigned long long)cyc[1]);
        for (auto &[k, v] : kinds) std::printf(" %s:%d", k.c_str(), v); std::printf(" (unused ST words differing: %zu)\n", ignoredTotal);
    }
}
