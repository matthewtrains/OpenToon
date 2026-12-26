// replay <recording> [repeat]: runs recorded VU1 calls (PS2X_VU1_RECORD) and prints a hash of everything they produce
#include "runtime/ps2_vu1.h"
#include "runtime/ps2_memory.h"
#include "runtime/gs/gs_frontend.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>
struct Call { uint32_t header[4]; VU1State state; std::vector<uint8_t> code, data; };
static uint64_t fnv(uint64_t h, const void *p, size_t n) { auto b = static_cast<const uint8_t *>(p); while (n--) h = (h ^ *b++) * 1099511628211ull; return h; }
int main(int argc, char **argv)
{
    std::FILE *f = std::fopen(argv[1], "rb");
    if (!f) return 1;
    std::vector<Call> calls;
    for (Call c;; calls.push_back(c))
    {
        c.code.resize(PS2_VU1_CODE_SIZE); c.data.resize(PS2_VU1_DATA_SIZE);
        if (std::fread(c.header, sizeof(c.header), 1, f) != 1 || std::fread(&c.state, sizeof(c.state), 1, f) != 1 ||
            std::fread(c.code.data(), c.code.size(), 1, f) != 1 || std::fread(c.data.data(), c.data.size(), 1, f) != 1) break;
    }
    auto memory = std::make_unique<PS2Memory>(); auto gs = std::make_unique<GS>(); auto vu = std::make_unique<VU1Interpreter>();
    if (!memory->initialize()) return 2;
    uint64_t hash = 14695981039346656037ull, packets = 0, bytes = 0, cycles = 0; bool hashing = true;
    memory->setGifPacketCallback([&](const uint8_t *d, uint32_t n) { ++packets; bytes += n; if (hashing) hash = fnv(fnv(hash, &n, 4), d, n); });
    const int repeat = argc > 2 ? std::atoi(argv[2]) : 1; double seconds = 0; const bool verbose = argc > 3;
    std::vector<uint8_t> previous;
    for (int r = 0; r < repeat; ++r)
        for (size_t i = 0; i < calls.size(); ++i)
        {
            const Call &c = calls[i]; hashing = r == 0;
            if (previous != c.code) { for (uint32_t a = 0; a < PS2_VU1_CODE_SIZE; a += 4) { uint32_t w; std::memcpy(&w, &c.code[a], 4); memory->write32(0x11008000u + a, w); } previous = c.code; }
            if (std::memcmp(memory->getVU1Code(), c.code.data(), c.code.size()) != 0) { std::puts("code upload failed"); return 3; }
            std::memcpy(memory->getVU1Data(), c.data.data(), c.data.size());
            vu->state() = c.state; const uint64_t before = c.state.cycles; (void)before;
            const auto t = std::chrono::steady_clock::now();
            if (c.header[0] == 0) vu->execute(memory->getVU1Code(), PS2_VU1_CODE_SIZE, memory->getVU1Data(), PS2_VU1_DATA_SIZE, *gs, memory.get(), c.header[1], c.header[2], c.header[3], 65536);
            else vu->resume(memory->getVU1Code(), PS2_VU1_CODE_SIZE, memory->getVU1Data(), PS2_VU1_DATA_SIZE, *gs, memory.get(), c.header[2], c.header[3], 65536);
            seconds += std::chrono::duration<double>(std::chrono::steady_clock::now() - t).count();
            if (r) continue;
            const VU1State &s = vu->state(); cycles = s.cycles;
            hash = fnv(hash, s.vf, sizeof(s.vf)); hash = fnv(hash, s.vi, sizeof(s.vi)); hash = fnv(hash, s.acc, sizeof(s.acc)); hash = fnv(hash, &s.q, 4); hash = fnv(hash, &s.p, 4); hash = fnv(hash, &s.i, 4);
            hash = fnv(hash, &s.r, 4); hash = fnv(hash, &s.pc, 4); hash = fnv(hash, &s.mac, 4); hash = fnv(hash, &s.clip, 4); hash = fnv(hash, &s.status, 4); hash = fnv(hash, &s.cycles, 8);
            hash = fnv(hash, memory->getVU1Data(), PS2_VU1_DATA_SIZE);
            if (verbose) std::printf("%zu pc=%x %016llx\n", i, c.header[1], static_cast<unsigned long long>(hash));
        }
    std::printf("calls=%zu packets=%llu bytes=%llu cycles=%llu hash=%016llx time=%.1f ms (%.1f Mcycles/s)\n", calls.size(), (unsigned long long)(packets / repeat), (unsigned long long)(bytes / repeat), (unsigned long long)cycles, (unsigned long long)hash, seconds * 1000 / repeat, cycles * repeat / seconds / 1e6);
}
