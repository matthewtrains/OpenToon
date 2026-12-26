// Creature from the Krusty Krab (SLUS-21391): places where the game needs a runtime handler instead of its own code.
// Kept apart from the generated sources so a change here rebuilds one file.
#include "game_overrides.h"
#include "ps2_runtime.h"
#include "ps2_runtime_macros.h"
#include "runtime/host_window_title.h"

namespace
{
    void applyKrustyKrab(PS2Runtime &)
    {
        setHostWindowTitle("SpongeBob SquarePants: Creature from the Krusty Krab");
    }
}

PS2_REGISTER_GAME_OVERRIDE("Creature from the Krusty Krab", "SLUS_213.91", 0x00100008u, 0u, applyKrustyKrab)
