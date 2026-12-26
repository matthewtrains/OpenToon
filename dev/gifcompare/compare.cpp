// gifcompare <recording> <out dir>: replays a drawing stream (PS2X_GIF_RECORD) on the CPU and the GPU renderer and reports,
// per vblank, the 8 KB pages of GS memory that clearly differ. env: FROM/TO vblanks to check, EVERY=<n packets> to look inside
// a vblank, SHOTS=<n> writes both pictures (CPU left, GPU right) every n vblanks instead of checking, STOP=<n> stops after n reports (writing cpu.vram and gpu.vram)
#include "runtime/gs/gs_frontend.h"
#include "runtime/gs/gs_cpu_backend.h"
#include "runtime/ps2_memory.h"
#include "runtime/gs/ps2_gs_memory.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
struct Header { uint32_t kind, size; uint64_t value; };
static int env(const char *n, int d) { const char *v = std::getenv(n); return v ? std::atoi(v) : d; }
int main(int argc, char **argv)
{
    std::FILE *f = std::fopen(argv[1], "rb"); if (!f) return 1; const std::string out = argv[2];
    static GSRegisters regs{}; std::vector<uint8_t> a(4 << 20), b(4 << 20);
    GS cpu; cpu.init(a.data(), (uint32_t)a.size(), nullptr);
    { auto be = std::make_unique<GSCpuBackend>(); be->SetAsync(true); cpu.setRasterBackend(std::move(be)); }
    auto gpu = createGSGpuRenderer(b.data(), (uint32_t)b.size(), &regs, {}); if (!gpu) return 2;
    const int from = env("FROM", 0), to = env("TO", 1 << 30), every = env("EVERY", 0); int stop = env("STOP", 10); int vb = 0, packet = 0; uint64_t trx[4] = {}; std::vector<uint8_t> data, va, vg;
    std::vector<bool> known(512);
    const auto check = [&](const char *where) {
        cpu.refreshDisplaySnapshot(); uint32_t n; const uint8_t *p = cpu.lockDisplaySnapshot(n); va.assign(p, p + n); cpu.unlockDisplaySnapshot(); gpu->SnapshotVram(vg);
        std::string pages; int count = 0;
        for (int pg = env("MINPAGE", 0); pg < 512; ++pg) { int d = 0; for (int i = pg * 8192; i < (pg + 1) * 8192; ++i) d += std::abs(int(va[i]) - int(vg[i])) > 48; const bool bad = d > 400; if (bad && !known[pg]) { ++count; char t[32]; std::snprintf(t, sizeof t, " %x:%d", pg, d); if (count <= 24) pages += t; } known[pg] = bad; }
        if (count) { std::printf("vblank %d packet %d (%s): %d new bad pages:%s\n", vb, packet, where, count, pages.c_str()); std::fflush(stdout); if (--stop <= 0) { for (int k = 0; k < 2; ++k) { std::FILE *o = std::fopen((out + (k ? "/gpu.vram" : "/cpu.vram")).c_str(), "wb"); std::fwrite((k ? vg : va).data(), 1, 4 << 20, o); std::fclose(o); } std::fflush(stdout); std::_Exit(0); } } };
    const int shots = env("SHOTS", 0); const bool fromVram = env("VRAM", 0) != 0;
    const int threshold = env("KEEP", 0); const auto shot = [&](uint32_t fbp) {
        cpu.refreshDisplaySnapshot(); uint32_t n; const uint8_t *p = cpu.lockDisplaySnapshot(n); va.assign(p, p + n); cpu.unlockDisplaySnapshot(); gpu->WriteRegister(0x0f, 0); if (env("VRAM", 0)) gpu->SnapshotVram(vg); std::vector<uint8_t> shown; uint32_t sw = 0, sh = 0; if (!env("VRAM", 0)) { std::vector<uint8_t> none(16); gpu->ReadLocalToHost(none.data(), 16); gpu->Present(shown, sw, sh, 1000); if (sw != 640 || sh != 448) std::printf("shown %ux%u\n", sw, sh); shown.resize(640 * 448 * 4); }
        std::vector<uint8_t> rgb(1280 * 448 * 3); long bad = 0;
        for (int y = 0; y < 448; ++y) for (int x = 0; x < 640; ++x) { const uint32_t c[2] = {GSMem::ReadCT32(va.data(), fbp * 32, 10, x, y), fromVram ? GSMem::ReadCT32(vg.data(), fbp * 32, 10, x, y) : reinterpret_cast<const uint32_t *>(shown.data())[y * 640 + x]}; bool d = false;
            for (int k = 0; k < 2; ++k) for (int i = 0; i < 3; ++i) { rgb[(y * 1280 + x + k * 640) * 3 + i] = uint8_t(c[k] >> (8 * i)); d |= std::abs(int(c[0] >> (8 * i) & 255) - int(c[1] >> (8 * i) & 255)) > 48; } bad += d; }
        std::printf("vblank %d: %ld pixels differ\n", vb, bad); std::fflush(stdout); if (bad < threshold) return; char t[400]; std::snprintf(t, sizeof t, "%s/shot_%05d.ppm", out.c_str(), vb); std::FILE *o = std::fopen(t, "wb"); std::fprintf(o, "P6\n1280 448\n255\n"); std::fwrite(rgb.data(), 1, rgb.size(), o); std::fclose(o); };
    Header h; while (std::fread(&h, sizeof h, 1, f) == 1)
    {
        const bool has = h.kind == 0 || h.kind == 2 || h.kind == 4; data.resize(has ? (h.size + 15u) & ~15u : 0); if (has && std::fread(data.data(), 1, data.size(), f) != data.size()) break;
        switch (h.kind)
        {
        case 0: cpu.processGIFPacket(data.data(), (uint32_t)data.size()); gpu->Packet(data.data(), (uint32_t)data.size()); break;
        case 1: if (h.size >= 0x50 && h.size <= 0x53) trx[h.size - 0x50] = h.value; if (h.size < 0x50 || h.size > 0x53) cpu.writeRegister((uint8_t)h.size, h.value); gpu->WriteRegister((uint8_t)h.size, h.value); break;
        case 2: cpu.uploadImageNative(trx[0], trx[1], trx[2], trx[3], data.data(), h.size); gpu->Image(data.data(), h.size); break;
        case 4: { uint64_t v[14]; std::memcpy(v, data.data(), sizeof v); regs.pmode = v[0]; regs.smode1 = v[1]; regs.smode2 = v[2]; regs.syncv = v[3]; regs.dispfb1 = v[4]; regs.display1 = v[5]; regs.dispfb2 = v[6]; regs.display2 = v[7]; regs.bgcolor = v[11]; regs.vsyncTick = v[12]; } ++vb; packet = 0; if (vb > to) return 0; { uint64_t fb; std::memcpy(&fb, &data[32], 8); if (vb >= from) { if (!shots) check("vblank"); else if (vb % shots == 0) shot(uint32_t(fb & 0x1ff)); } } if (vb % 200 == 0) { std::printf("... vblank %d\n", vb); std::fflush(stdout); } continue;
        }
        ++packet; if (every && vb + 1 >= from && packet % every == 0) check("packet");
    }
    std::printf("end after %d vblanks\n", vb); std::fflush(stdout); std::_Exit(0);
}
