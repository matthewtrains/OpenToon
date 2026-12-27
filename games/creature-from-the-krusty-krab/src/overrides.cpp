// Creature from the Krusty Krab (SLUS-21391): places where the game needs a runtime handler instead of its own code.
// Kept apart from the generated sources so a change here rebuilds one file.
#include <algorithm>
#include <bit>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include "game_overrides.h"
#include "ps2_runtime.h"
#include "ps2_runtime_macros.h"
#include "runtime/guest_memory_layout.h"
#include "runtime/host_settings.h"
#include "runtime/host_window_title.h"
#include "runtime/input_track.h"

namespace
{
    // For test runs: PS2X_SAVE_TEST=1 makes the start of a new game ask about saving, as every later level change does.
    constexpr uint32_t kChangeLevel = 0x003631d8u;
    using Function = PS2Runtime::RecompiledFunction;
    Function g_changeLevel;

    void changeLevel(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (ctx->pc == kChangeLevel && getRegU32(ctx, 5) == 0u)
            SET_GPR_U32(ctx, 5, 7u);
        g_changeLevel(rdram, ctx, runtime);
    }

    // The engine measures how long each picture took and moves everything by that much. It holds itself to a rate that
    // the game picks with one of these two functions: 30 for the levels, 60 for the menus. Both take the player's limit.
    constexpr uint32_t kRunAt30 = 0x0030f9f0u, kRunAt60 = 0x0030fa38u;
    constexpr uint32_t kEngine = 0x005c38b4u, kEngineRate = 0x18u;
    Function g_runAt30, g_runAt60;

    void setRate(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        static const char *const testRate = std::getenv("PS2X_FPS"); // for test runs, instead of the setting
        const int rate = testRate ? std::atoi(testRate) : std::max(hostSettings().fpsLimit, 60);
        WRITE32(READ32(kEngine) + kEngineRate, std::bit_cast<uint32_t>(static_cast<float>(rate)));
    }

    void runAt30(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        g_runAt30(rdram, ctx, runtime);
        setRate(rdram, ctx, runtime);
    }

    void runAt60(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        g_runAt60(rdram, ctx, runtime);
        setRate(rdram, ctx, runtime);
    }

    constexpr uint32_t kStartLevel = 0x0028b780u, kFirstLevelName = 0x00531e38u;
    constexpr uint32_t kFreeMemory = 0x000ff000u; // below the program, where only the console's own kernel would be
    Function g_startLevel;

    void startLevel(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (ctx->pc == kStartLevel && getRegU32(ctx, 5) == kFirstLevelName)
        {
            char name[64] = {};
            std::strncpy(name, std::getenv("PS2X_LEVEL"), sizeof(name) - 1u);
            std::memcpy(rdram + kFreeMemory, name, sizeof(name));
            SET_GPR_U32(ctx, 5, kFreeMemory);
        }
        g_startLevel(rdram, ctx, runtime);
    }

    // Recording and playing input: a run only repeats itself if every picture takes the game equally far and chance starts
    // from the same point. The engine works out the time step (0x3b1a30) and then calls kAfterTimeStep.
    constexpr uint32_t kAfterTimeStep = 0x00426060u, kAfterTimeStepReturn = 0x003b1c10u;
    constexpr uint32_t kSeconds = 0x00634fc8u, kPictures = 0x00634fccu, kSecondsSum = 0x00634fd0u, kRealSeconds = 0x00634fd4u;
    constexpr uint32_t kRealPictures = 0x006350b4u, kPicturesSum = 0x006350b8u;
    constexpr uint32_t kUpdateLevel = 0x001ecc90u, kLevelPictures = 0x00566a4cu, kLibraryState = 0x0052835cu, kRandom = 0x58u;
    Function g_afterTimeStep, g_updateLevel;
    bool g_trackAsked = false;

    void writeFloat(uint8_t *rdram, uint32_t address, float value) { std::memcpy(rdram + address, &value, sizeof(value)); }
    float readFloat(const uint8_t *rdram, uint32_t address)
    {
        float value;
        std::memcpy(&value, rdram + address, sizeof(value));
        return value;
    }

    void updateLevel(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (ctx->pc == kUpdateLevel)
            g_trackAsked = true;
        g_updateLevel(rdram, ctx, runtime);
    }

    void afterTimeStep(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (ctx->pc == kAfterTimeStep && getRegU32(ctx, 31) == kAfterTimeStepReturn && g_trackAsked)
        {
            static float secondsSum = 0.0f, picturesSum = 0.0f;
            static bool started = false;
            const float length = 1.0f / 60.0f, scale = readFloat(rdram, kSeconds) / readFloat(rdram, kRealSeconds);
            const uint32_t random = READ32(kLibraryState) + kRandom;
            if (!started)
            {
                started = true;
                input_track::start();
                WRITE32(random, 1u);
                WRITE32(kLevelPictures, 0u);
            }
            else
                input_track::nextPicture();
            // The slow motion factor comes out of a division; rounding it takes away what the measured time left in it.
            const float seconds = length * std::round(scale * 4096.0f) / 4096.0f;
            secondsSum += seconds;
            picturesSum += seconds * 60.0f;
            writeFloat(rdram, kSeconds, seconds);
            writeFloat(rdram, kRealSeconds, length);
            writeFloat(rdram, kPictures, seconds * 60.0f);
            writeFloat(rdram, kRealPictures, 1.0f);
            writeFloat(rdram, kSecondsSum, secondsSum);
            writeFloat(rdram, kPicturesSum, picturesSum);
            const uint32_t picture = input_track::picture();
            if (picture % 60u == 0u)
                std::fprintf(stderr, "[track] picture %u level %u random %08x scale %g\n", picture, READ32(kLevelPictures), READ32(random), scale);
            static const char *const dumpAt = std::getenv("PS2X_TRACK_DUMP"); // <picture>:<file>, the memory at that picture
            if (dumpAt && std::strchr(dumpAt, ':') && static_cast<uint32_t>(std::atoi(dumpAt)) == picture)
                if (std::FILE *file = std::fopen(std::strchr(dumpAt, ':') + 1, "wb"))
                {
                    std::fwrite(rdram, 1, 32u << 20, file);
                    std::fclose(file);
                }
        }
        g_afterTimeStep(rdram, ctx, runtime);
    }

    void applyKrustyKrab(PS2Runtime &runtime)
    {
        setHostWindowTitle("SpongeBob SquarePants: Creature from the Krusty Krab");

        // The game claims nearly its whole heap as one pool for its own allocator.
        g_guestMemoryLayout.guestManagesHeap = true;

        // The engine's own log: its text went to the development kit.
        ps2_game_overrides::bindAddressHandler(runtime, 0x0043f858u, "printf");

        // For test runs: the movie player does nothing, so every movie counts as finished at once.
        if (std::getenv("PS2X_SKIP_MOVIES") != nullptr)
            ps2_game_overrides::bindAddressHandler(runtime, 0x00436a40u, "ret0");

        if (std::getenv("PS2X_ORIGINAL_RATE") == nullptr)
        {
            g_runAt30 = runtime.lookupFunction(kRunAt30);
            g_runAt60 = runtime.lookupFunction(kRunAt60);
            runtime.replaceFunction(kRunAt30, runAt30);
            runtime.replaceFunction(kRunAt60, runAt60);
        }

        if (std::getenv("PS2X_SAVE_TEST") != nullptr)
        {
            g_changeLevel = runtime.lookupFunction(kChangeLevel);
            runtime.replaceFunction(kChangeLevel, changeLevel);
        }

        if (input_track::wanted())
        {
            g_afterTimeStep = runtime.lookupFunction(kAfterTimeStep);
            g_updateLevel = runtime.lookupFunction(kUpdateLevel);
            runtime.replaceFunction(kAfterTimeStep, afterTimeStep);
            runtime.replaceFunction(kUpdateLevel, updateLevel);
        }

        // For test runs: PS2X_LEVEL="SB 2_0" makes a new game start there instead of in the first race. The names are those of the
        // "_world" packages on the disc.
        if (std::getenv("PS2X_LEVEL") != nullptr)
        {
            g_startLevel = runtime.lookupFunction(kStartLevel);
            runtime.replaceFunction(kStartLevel, startLevel);
        }

        // The streaming driver on the sound processor calls the game when a file has arrived. The game's own request
        // loop answers; only the packet for the answer comes from the runtime.
        ps2_game_overrides::bindAddressHandler(runtime, 0x004eaa08u, "sceRpcGetFPacket");
        ps2_game_overrides::bindAddressHandler(runtime, 0x004eaa38u, "sceRpcGetFPacket2");
    }
}

PS2_REGISTER_GAME_OVERRIDE("Creature from the Krusty Krab", "SLUS_213.91", 0x00100008u, 0u, applyKrustyKrab)
