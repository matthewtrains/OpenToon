// Attack of the Toybots (SLUS-21605): places where the game needs a runtime handler instead of its own code.
// Kept apart from the generated sources so a change here rebuilds one file.
#include "game_overrides.h"
#include "ps2_runtime.h"
#include "ps2_runtime_macros.h"
#include "runtime/guest_memory_layout.h"
#include "runtime/host_window_title.h"

namespace
{
    void applyToybots(PS2Runtime &runtime)
    {
        setHostWindowTitle("Nicktoons: Attack of the Toybots");

        // The game claims nearly its whole heap as one pool for its own allocator.
        g_guestMemoryLayout.guestManagesHeap = true;

        // sceDevctl("cdrom0:", ...): drive preparation during boot. The runtime serves files itself, so there is no IOP
        // file server to answer the request.
        ps2_game_overrides::bindAddressHandler(runtime, 0x0019c838u, "ret0");
    }
}

PS2_REGISTER_GAME_OVERRIDE("Attack of the Toybots", "SLUS_216.05", 0x00100008u, 0u, applyToybots)
