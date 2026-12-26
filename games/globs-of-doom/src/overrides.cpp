// Globs of Doom (SLUS-21818): places where the game needs a runtime handler instead of its own code.
// Kept apart from the generated sources so a change here rebuilds one file.
#include "game_overrides.h"
#include "ps2_runtime.h"
#include "ps2_runtime_macros.h"
#include "runtime/guest_memory_layout.h"
#include "runtime/host_settings.h"
#include "runtime/host_window_title.h"
#include "settings_menu.h"

#include <algorithm>
#include <atomic>
#include <bit>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <thread>

namespace
{
    // PS2X_TRACE_MOVIE=1: while a movie plays, print each new decoded frame with the vblank it came in, the demuxed
    // sound still waiting (bytes) and the undecoded video (bytes).
    void traceMovie(PS2Runtime *runtime)
    {
        const uint8_t *ram = runtime->memory().getRDRAM();
        const auto word = [ram](uint32_t address) {
            uint32_t value = 0;
            std::memcpy(&value, ram + (address & 0x1ffffffu), 4);
            return value;
        };
        const auto start = std::chrono::steady_clock::now();
        uint32_t lastFrame = 0;
        for (;; std::this_thread::sleep_for(std::chrono::milliseconds(1)))
        {
            const uint32_t player = word(0x3d8f48u), stream = word(0x3d8f24u);
            if (player == 0 || stream == 0 || word(stream + 84) == lastFrame)
                continue;
            lastFrame = word(stream + 84);
            const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - start).count();
            const int32_t video = static_cast<int32_t>(word(stream + 248) - word(stream + 256));
            std::fprintf(stderr, "[movie] %lld vblank %llu frame %u/%u sound %u/%u video %d/%u\n", static_cast<long long>(ms),
                         static_cast<unsigned long long>(runtime->memory().gs().vsyncTick.load()), lastFrame, word(stream + 80),
                         word(stream + 272), word(stream + 264), video < 0 ? video + static_cast<int32_t>(word(stream + 244)) : video,
                         word(stream + 244));
        }
    }

    // Options > Display Settings has a 16:9 mode, but the game never saves the choice. The settings file does, and
    // picks the shape at startup; shapes other than 4:3 and 16:9 extend the game's 16:9 mode.
    constexpr float kNarrow = 4.0f / 3.0f;
    constexpr float kWide = 16.0f / 9.0f;
    float g_shownAspect = kNarrow;
    PS2Runtime::RecompiledFunction g_setWidescreen = nullptr;

    // What the game's own function at 0x131a30 does, for any shape. The menus are drawn 910x586 units large.
    void applyAspect(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime, float aspect)
    {
        const uint32_t renderer = READ32(0x3d93f0u);
        const uint32_t gui = READ32(0x3d951cu);
        const uint32_t root = gui != 0u ? READ32(gui + 308u) : 0u;
        if (renderer == 0u || root == 0u)
            return; // still starting up
        const auto writeFloat = [=](uint32_t address, float value) { WRITE32(address, std::bit_cast<uint32_t>(value)); };
        const float width = static_cast<float>(READ32(0x413ca8u));
        const float height = static_cast<float>(READ32(0x413cacu));
        const float pixel = aspect * height / width;
        const bool wide = aspect > kNarrow + 0.01f;
        const float scaleY = !wide ? height / 586.0f : width / 910.0f * std::min(aspect, kWide) * height / width;
        WRITE32(renderer + 20u, wide ? 1u : 0u);
        writeFloat(root + 112u, scaleY / pixel);
        writeFloat(root + 116u, scaleY);
        WRITE32(root + 164u, READ32(root + 164u) | 2u);
        if (const uint32_t views = READ32(0x3d9080u)) // both players' views in a level
        {
            WRITE8(READ32(views + 12u) + 388u, 1u);
            WRITE8(READ32(views + 16u) + 388u, 1u);
        }
        writeFloat(0x413cb4u, pixel);
        g_shownAspect = aspect;
    }

    // 0x286080: the shape of a pixel. The camera and the menus ask for it every frame.
    void pixelAspect(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        const float wanted = hostAspectRatio();
        if (std::abs(wanted - g_shownAspect) > 0.001f)
            applyAspect(rdram, ctx, runtime, wanted);
        ctx->f[0] = std::bit_cast<float>(READ32(0x413cb4u));
        ctx->pc = getRegU32(ctx, 31);
    }

    // 0x131a30(app, wide): the player picked 16:9 or 4:3 in the menu.
    void setWidescreen(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        const bool wide = (getRegU32(ctx, 5) & 0xffu) != 0u;
        setHostAspect(wide ? "16:9" : "4:3");
        g_shownAspect = wide ? kWide : kNarrow;
        g_setWidescreen(rdram, ctx, runtime);
    }

    // The movies are all 640x448, but only the logos of THQ and Nickelodeon are 4:3. The others are 640x360 with black
    // bars, meant for the game's 4:3 mode.
    const uint8_t *g_ram = nullptr;
    std::atomic<bool> g_movieHasBars{false};
    bool moviePicture(HostPicture &picture)
    {
        uint32_t player = 0u;
        std::memcpy(&player, g_ram + 0x3d8f48u, 4);
        if (player == 0u || player >= PS2_RAM_SIZE - 64u || g_ram[player + 40u] == 0u)
            return false;
        if (g_movieHasBars.load(std::memory_order_relaxed))
            picture = {16.0f / 9.0f, 44.0f / 448.0f, 44.0f / 448.0f};
        return true;
    }

    // 0x110ed0(player, name, ...). PS2X_PLAY_MOVIE=<name> plays that movie in place of the first one, for testing.
    PS2Runtime::RecompiledFunction g_playMovie = nullptr;
    void playMovie(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        static const char *wanted = std::getenv("PS2X_PLAY_MOVIE");
        if (wanted && std::strlen(wanted) < 64u)
        {
            const uint32_t name = runtime->guestMalloc(64u);
            std::memcpy(rdram + name, wanted, std::strlen(wanted) + 1u);
            SET_GPR_U32(ctx, 5, name);
            wanted = nullptr;
        }
        const char *name = reinterpret_cast<const char *>(rdram + (getRegU32(ctx, 5) & 0x1ffffffu));
        const bool logo = _strnicmp(name, "THQ", 3) == 0 || _strnicmp(name, "NICK", 4) == 0;
        g_movieHasBars = !logo;
        // PS2X_SKIP_MOVIES=intro skips only the logos.
        static const char *skip = std::getenv("PS2X_SKIP_MOVIES");
        if (skip && std::strcmp(skip, "intro") == 0 && (logo || _strnicmp(name, "INCIN", 5) == 0))
        {
            SET_GPR_U32(ctx, 2, 0u);
            ctx->pc = getRegU32(ctx, 31);
            return;
        }
        ctx->pc = 0x00110ed0u;
        g_playMovie(rdram, ctx, runtime);
    }

    // 0x183830(manager, name, ...): starts the subtitles of a movie or speech. PS2X_SUBTITLES=1 turns them on whatever the
    // setting is, for testing.
    PS2Runtime::RecompiledFunction g_startSubtitles = nullptr;
    void startSubtitles(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        WRITE8(READ32(READ32(0x3d98c4u) + 12u) + 0x8c6au, 0u);
        ctx->pc = 0x00183830u;
        g_startSubtitles(rdram, ctx, runtime);
    }

    // The material loader (0x120000) marks a texture layer as reflective when its mode on the disc is 4. The disc says
    // so for Madame Gorgeous's weapon too, although its texture is a painted skin and not a reflection: the gun came
    // out as grey streaks. Leave that one with its own texture coordinates. S5 holds the material's name in the loader.
    PS2Runtime::RecompiledFunction g_setReflective;
    void setReflective(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        const uint32_t name = getRegU32(ctx, 21) & PS2_RAM_MASK;
        if (getRegU32(ctx, 31) == 0x00120544u && std::strncmp(reinterpret_cast<const char *>(rdram + name), "bgweapon", 9) == 0)
        {
            ctx->pc = getRegU32(ctx, 31);
            return;
        }
        ctx->pc = 0x00137b60u;
        g_setReflective(rdram, ctx, runtime);
    }

    void applyGlobsOfDoom(PS2Runtime &runtime)
    {
        setHostWindowTitle("SpongeBob SquarePants Featuring Nicktoons: Globs of Doom");

        // The game claims nearly its whole heap as one pool for its own allocator.
        g_guestMemoryLayout.guestManagesHeap = true;

        // sceDevctl("cdrom0:", ...): drive preparation during boot. The game ignores the result, and the
        // runtime serves files itself, so there is no IOP file server to answer the request.
        ps2_game_overrides::bindAddressHandler(runtime, 0x0034f310u, "ret0");

        runtime.replaceFunction(0x00286080u, pixelAspect);
        g_setWidescreen = runtime.lookupFunction(0x00131a30u);
        runtime.replaceFunction(0x00131a30u, setWidescreen);
        g_setReflective = runtime.lookupFunction(0x00137b60u);
        runtime.replaceFunction(0x00137b60u, setReflective);
        installSettingsMenu(runtime);

        if (std::getenv("PS2X_SUBTITLES") != nullptr)
        {
            g_startSubtitles = runtime.lookupFunction(0x00183830u);
            runtime.replaceFunction(0x00183830u, startSubtitles);
        }
        g_ram = runtime.memory().getRDRAM();
        setHostPictureSource(moviePicture);
        g_playMovie = runtime.lookupFunction(0x00110ed0u);
        runtime.replaceFunction(0x00110ed0u, playMovie);

        // For test runs: the movie player's Play() does nothing, so every movie counts as finished at once.
        if (const char *skip = std::getenv("PS2X_SKIP_MOVIES"); skip && std::strcmp(skip, "intro") != 0)
            ps2_game_overrides::bindAddressHandler(runtime, 0x00110ed0u, "ret0");

        if (std::getenv("PS2X_TRACE_MOVIE") != nullptr)
            std::thread(traceMovie, &runtime).detach();
    }
}

PS2_REGISTER_GAME_OVERRIDE("Globs of Doom", "SLUS_218.18", 0x00100008u, 0u, applyGlobsOfDoom)
