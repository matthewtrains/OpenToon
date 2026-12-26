// Battle for Volcano Island (SLUS-21469): places where the game needs a runtime handler instead of its own code.
// Kept apart from the generated sources so a change here rebuilds one file.
#include "game_overrides.h"
#include "ps2_runtime.h"
#include "ps2_runtime_macros.h"
#include "runtime/guest_memory_layout.h"
#include "runtime/host_settings.h"
#include "runtime/host_window_title.h"

#include <algorithm>
#include <bit>
#include <cstdlib>
#include <cstring>
#include <string>

namespace
{
    using Function = PS2Runtime::RecompiledFunction;

    // 0x29da78 sets the size of a menu element. The menus and the in-game displays are laid out on a page of 640x480 units,
    // which the game stretches over the picture. A wider page keeps their shape and puts what belongs to an edge at the
    // edge. Fades and the bars of cutscenes are as wide as the page; the start-up pictures keep their own shape.
    void setElementSize(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        float width = ctx->f[12];
        const uint32_t caller = getRegU32(ctx, 31);
        if (caller == 0x00157188u)
            width = 640.0f;
        else if (width == 640.0f)
            width *= std::max(1.0f, hostAspectRatio() / (4.0f / 3.0f));
        WRITE32(getRegU32(ctx, 4) + 60u, std::bit_cast<uint32_t>(width));
        WRITE32(getRegU32(ctx, 4) + 64u, std::bit_cast<uint32_t>(ctx->f[13]));
        ctx->pc = caller;
    }

    // For test runs: PS2X_LEVEL=<code> goes to that level where the title screen would open: A1L1 to A1L5, A2L1, A2L2, A2L4,
    // A3L2, A3L3, HUB1 to HUB3, BON1 to BON9. The notices before it stay, since the game loads its shared data behind them.
    constexpr uint32_t kGoToLevel = 0x00194118u, kPushState = 0x0014fd10u, kPushTitleReturn = 0x00156cc8u;
    constexpr uint32_t kLevels = 0x00327ce4u;
    constexpr uint32_t kLevelCode = 0x002ff238u; // the name of a command line option, which has been read by then
    Function g_goToLevel, g_pushState;
    std::string g_level;

    void pushState(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (ctx->pc != kPushState || getRegU32(ctx, 31) != kPushTitleReturn)
        {
            g_pushState(rdram, ctx, runtime);
            return;
        }
        std::memcpy(getMemPtr(rdram, kLevelCode), g_level.c_str(), g_level.size() + 1u);
        // Each of the 22 levels lists the ones to finish before it (their number comes first in its entry): none in a test run
        const uint32_t table = READ32(READ32(READ32(kLevels) + 324u) + 8u);
        for (uint32_t i = 0u; i < 22u; ++i)
            WRITE32(table + i * 24u, 0u);
        SET_GPR_U32(ctx, 4, READ32(kLevels));
        SET_GPR_U32(ctx, 5, kLevelCode);
        SET_GPR_U32(ctx, 6, 0u);
        ctx->pc = kGoToLevel;
        g_goToLevel(rdram, ctx, runtime);
    }

    // The start-up screens (state at +296): 0 = legal text while the shared data loads, 1 to 3 = movies, 4 = the FMOD logo.
    // The logo is left out; the legal text names FMOD too.
    constexpr uint32_t kShowLogo = 0x00157020u, kEnterStartScreen = 0x00157080u, kStartScreenOver = 0x00156ef8u;
    Function g_enterStartScreen, g_startScreenOver;

    void showLogo(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        ctx->pc = kEnterStartScreen;
        g_enterStartScreen(rdram, ctx, runtime);
    }

    // Has the screen been shown for its 5 seconds? Test runs that go to a level do not wait for the legal text either.
    void startScreenOver(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (ctx->pc == kStartScreenOver && (!g_level.empty() || READ32(getRegU32(ctx, 4) + 296u) == 4u))
        {
            SET_GPR_U32(ctx, 2, 1u);
            ctx->pc = getRegU32(ctx, 31);
        }
        else
            g_startScreenOver(rdram, ctx, runtime);
    }

    // 0x28f9d8: the shape of a pixel, which the camera (0x2860a0) asks for when its angle changes. The game knows 4:3 only.
    void pixelAspect(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        constexpr float kLines = 448.0f / 640.0f, kNarrow = 4.0f / 3.0f;
        const float aspect = hostAspectRatio();
        ctx->f[0] = aspect * kLines;
        if (getRegU32(ctx, 31) != 0x00286190u || aspect <= kNarrow)
            return;
        // The camera has an angle across: show more at the sides, not less at the top and bottom. It has the two
        // scales at sp+8 and sp+12, and is about to multiply the second by the result.
        const uint32_t across = getRegU32(ctx, 29) + 8u;
        WRITE32(across, std::bit_cast<uint32_t>(std::bit_cast<float>(READ32(across)) * kNarrow / aspect));
        ctx->f[0] = kNarrow * kLines;
    }

    // The purple swirl behind menus and loading screens (drawn by 0x17c0c8) is a round model that just fills a 4:3 picture.
    constexpr uint32_t kDrawModel = 0x0012bc38u;
    Function g_drawModel;

    void drawModel(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (ctx->pc == kDrawModel && getRegU32(ctx, 31) == 0x0017c1e0u)
        {
            const uint32_t scale = READ32(getRegU32(ctx, 16) + 12u) + 32u;
            // 12 fills any picture up to 21:9; most of it vanishes from about 15
            const float size = hostAspectRatio() > 1.34f ? 12.0f : 10.0f;
            WRITE32(scale, std::bit_cast<uint32_t>(size));
            WRITE32(scale + 4u, std::bit_cast<uint32_t>(size));
        }
        g_drawModel(rdram, ctx, runtime);
    }

    void applyVolcanoIsland(PS2Runtime &runtime)
    {
        setHostWindowTitle("Nicktoons: Battle for Volcano Island");

        // The game claims nearly its whole heap as one pool for its own allocator.
        g_guestMemoryLayout.guestManagesHeap = true;

        // sceDevctl("cdrom0:", ...): drive preparation during boot. The game ignores the result, and the
        // runtime serves files itself, so there is no IOP file server to answer the request.
        ps2_game_overrides::bindAddressHandler(runtime, 0x001c2d38u, "ret0");

        runtime.replaceFunction(0x0029da78u, setElementSize);
        g_enterStartScreen = runtime.lookupFunction(kEnterStartScreen);
        g_startScreenOver = runtime.lookupFunction(kStartScreenOver);
        runtime.replaceFunction(kShowLogo, showLogo);
        runtime.replaceFunction(kStartScreenOver, startScreenOver);
        runtime.replaceFunction(0x0028f9d8u, pixelAspect);
        g_drawModel = runtime.lookupFunction(kDrawModel);
        runtime.replaceFunction(kDrawModel, drawModel);

        // For test runs: the movie player's Play() (0x10f5f0) does nothing, so every movie counts as finished at once.
        if (std::getenv("PS2X_SKIP_MOVIES") != nullptr)
            ps2_game_overrides::bindAddressHandler(runtime, 0x0010f5f0u, "ret0");

        if (const char *level = std::getenv("PS2X_LEVEL"); level && *level && std::strlen(level) < 12u)
        {
            g_level = level;
            g_goToLevel = runtime.lookupFunction(kGoToLevel);
            g_pushState = runtime.lookupFunction(kPushState);
            runtime.replaceFunction(kPushState, pushState);
        }
    }
}

PS2_REGISTER_GAME_OVERRIDE("Battle for Volcano Island", "SLUS_214.69", 0x00100008u, 0u, applyVolcanoIsland)
