// Creature from the Krusty Krab (SLUS-21391): places where the game needs a runtime handler instead of its own code.
// Kept apart from the generated sources so a change here rebuilds one file.
#include <cstdlib>
#include "game_overrides.h"
#include "ps2_runtime.h"
#include "ps2_runtime_macros.h"
#include "runtime/guest_memory_layout.h"
#include "runtime/host_window_title.h"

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

        if (std::getenv("PS2X_SAVE_TEST") != nullptr)
        {
            g_changeLevel = runtime.lookupFunction(kChangeLevel);
            runtime.replaceFunction(kChangeLevel, changeLevel);
        }

        // The streaming driver on the sound processor calls the game when a file has arrived. The game's own request
        // loop answers; only the packet for the answer comes from the runtime.
        ps2_game_overrides::bindAddressHandler(runtime, 0x004eaa08u, "sceRpcGetFPacket");
        ps2_game_overrides::bindAddressHandler(runtime, 0x004eaa38u, "sceRpcGetFPacket2");
    }
}

PS2_REGISTER_GAME_OVERRIDE("Creature from the Krusty Krab", "SLUS_213.91", 0x00100008u, 0u, applyKrustyKrab)
