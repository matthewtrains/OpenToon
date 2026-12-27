// Globs of Doom: the player's settings as part of the game's own menus. The pages are changed when the game parses
// them; the buttons are handled where the game handles its own.
#include "settings_menu.h"

#include "ps2_runtime.h"
#include "ps2_runtime_macros.h"
#include "runtime/host_settings.h"
#include "xui_page.h"

#include <array>
#include <cstring>
#include <string>

namespace
{
    using Function = PS2Runtime::RecompiledFunction;

    constexpr uint32_t kParsePage = 0x002ae520u;        // (page, file)
    constexpr uint32_t kSetText = 0x002bc070u;          // XuiButton: (button, text, length); keeps the pointer
    constexpr uint32_t kGetString = 0x00298b40u;        // (table, id)
    constexpr uint32_t kSetNeighbour = 0x002bc8c0u;     // (button, direction, other)
    constexpr uint32_t kShow = 0x0011b200u;             // (widget, visible)
    constexpr uint32_t kFocus = 0x0015a3f0u;            // (menu, button)
    constexpr uint32_t kDisplayPressed = 0x001489a0u;   // (menu, button)
    constexpr uint32_t kMainMenuPressed = 0x001584d0u;  // (menu, button)
    Function g_parsePage, g_setText, g_getString, g_setNeighbour, g_show, g_focus, g_mainMenuPressed;

    enum Row
    {
        Aspect,
        Resolution,
        Textures,
        AntiAliasing,
        FpsLimit,
        Fullscreen,
        RowCount
    };
    // The first two are the page's own buttons, which the game looks up by name.
    constexpr std::array<std::u16string_view, RowCount> kRowNames{u"Button16x9", u"Button4x3", u"ButtonTextures", u"ButtonAntiAliasing", u"ButtonFpsLimit", u"ButtonFullscreen"};

    // Memory of the game's address space for what it only reads.
    struct GuestText
    {
        uint32_t rows[RowCount]{};
        uint32_t title = 0u;
        uint32_t exit = 0u;
    } g_text;
    constexpr uint32_t kTextBytes = 64u;

    std::u16string rowText(int row)
    {
        const HostSettings &s = hostSettings();
        std::string text;
        switch (row)
        {
        case Aspect:
            text = "ASPECT RATIO: " + (s.aspect == "auto" ? std::string("AUTO") : s.aspect);
            break;
        case Resolution:
            text = s.resolution >= 6 ? "RESOLUTION: 4K" : "RESOLUTION: " + std::to_string(s.resolution) + "X";
            break;
        case Textures:
            text = hostTexturePack().empty() ? "UPSCALED TEXTURES: N/A" : s.upscaledTextures ? "UPSCALED TEXTURES: ON" : "UPSCALED TEXTURES: OFF";
            break;
        case AntiAliasing:
            text = s.resolution >= 4 ? "ANTI-ALIASING: N/A" : s.antiAliasing ? "ANTI-ALIASING: ON" : "ANTI-ALIASING: OFF";
            break;
        case FpsLimit:
            text = "FPS LIMIT: " + std::to_string(s.fpsLimit);
            break;
        default:
            text = s.fullscreen ? "FULLSCREEN: ON" : "FULLSCREEN: OFF";
            break;
        }
        return {text.begin(), text.end()};
    }

    void writeText(uint8_t *rdram, uint32_t address, std::u16string_view text)
    {
        const size_t length = std::min<size_t>(text.size(), kTextBytes / 2u - 1u);
        std::memcpy(rdram + address, text.data(), length * 2u);
        std::memset(rdram + address + length * 2u, 0, 2u);
    }

    void allocateText(uint8_t *rdram, PS2Runtime *runtime)
    {
        if (g_text.exit != 0u)
            return;
        for (uint32_t &row : g_text.rows)
            row = runtime->guestMalloc(kTextBytes);
        g_text.title = runtime->guestMalloc(kTextBytes);
        g_text.exit = runtime->guestMalloc(kTextBytes);
        writeText(rdram, g_text.title, u"DISPLAY SETTINGS");
        writeText(rdram, g_text.exit, u"EXIT TO DESKTOP");
    }

    // Goes on in a function of the game, which returns to this one's caller.
    void continueIn(uint32_t address, Function function, uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        ctx->pc = address;
        function(rdram, ctx, runtime);
    }

    bool buildDisplayPage(XuiPage &page)
    {
        constexpr float kWidth = 380.0f, kHeight = 40.0f, kLeft = 129.0f - kWidth * 0.5f, kTop = 66.0f, kSpacing = 41.0f;
        for (int row = 0; row < RowCount; ++row)
        {
            const std::u16string text = rowText(row);
            const XuiPage::Button button{kRowNames[row], kLeft, kTop + kSpacing * static_cast<float>(row), kWidth, kHeight,
                                         u"ButtonMenuLong", kRowNames[(row + RowCount - 1) % RowCount], kRowNames[(row + 1) % RowCount], text};
            // Later buttons are drawn in front; the order on the page does not matter otherwise.
            if (!page.setButton(button, row <= Resolution ? std::u16string_view{} : kRowNames[Aspect]))
                return false;
        }
        return true;
    }

    // Room for a fifth button. The page has one already, a level select that the game hides.
    bool buildMainPage(XuiPage &page)
    {
        constexpr std::array<std::u16string_view, 5> kButtons{u"NewGameButton", u"LoadGameButton", u"OptionsButton", u"CreditsButton", u"LevelSelectButton"};
        for (size_t i = 0; i < kButtons.size(); ++i)
            if (!page.moveButton(kButtons[i], 4.51f, 3.0f + 40.0f * static_cast<float>(i)))
                return false;
        return true;
    }

    void parsePage(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        const uint32_t file = getRegU32(ctx, 5) & 0x1fffffffu;
        XuiPage page;
        if (file < PS2_RAM_SIZE && page.load(rdram + file, PS2_RAM_SIZE - file))
        {
            allocateText(rdram, runtime);
            const bool changed = page.find(u"DisplaySettingsMenu") != 0u ? buildDisplayPage(page)
                                 : page.find(u"LevelSelectButton") != 0u ? buildMainPage(page)
                                                                         : false;
            if (changed)
            {
                // The game may go on reading the file, so a copy stays until the same page is loaded again.
                static uint32_t copies[2]{};
                static uint32_t sizes[2]{};
                const int slot = page.find(u"DisplaySettingsMenu") != 0u ? 0 : 1;
                const std::vector<uint8_t> bytes = page.save();
                if (sizes[slot] < bytes.size())
                {
                    copies[slot] = runtime->guestMalloc(static_cast<uint32_t>(bytes.size()) + 256u);
                    sizes[slot] = copies[slot] != 0u ? static_cast<uint32_t>(bytes.size()) + 256u : 0u;
                }
                if (copies[slot] != 0u)
                {
                    std::memcpy(rdram + copies[slot], bytes.data(), bytes.size());
                    SET_GPR_U32(ctx, 5, copies[slot]);
                }
            }
        }
        continueIn(kParsePage, g_parsePage, rdram, ctx, runtime);
    }

    // The Display Settings page names its two buttons "16:9" and "4:3" when it opens.
    void setText(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        const uint32_t text = getRegU32(ctx, 5);
        const int row = text == 0x00392a28u ? Aspect : text == 0x00392a58u ? Resolution : -1;
        if (row >= 0 && g_text.rows[row] != 0u)
        {
            writeText(rdram, g_text.rows[row], rowText(row));
            SET_GPR_U32(ctx, 5, g_text.rows[row]);
        }
        continueIn(kSetText, g_setText, rdram, ctx, runtime);
    }

    void getString(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        const uint32_t caller = getRegU32(ctx, 31);
        const uint32_t text = caller == 0x00148860u ? g_text.title : caller == 0x00158404u ? g_text.exit : 0u;
        if (text != 0u)
        {
            SET_GPR_U32(ctx, 2, text);
            ctx->pc = caller;
            return;
        }
        continueIn(kGetString, g_getString, rdram, ctx, runtime);
    }

    // The main menu links its first and last button; the hidden one goes between them.
    void setNeighbour(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        const uint32_t caller = getRegU32(ctx, 31);
        if (caller == 0x0015842cu || caller == 0x0015843cu)
            SET_GPR_U32(ctx, 6, READ32(getRegU32(ctx, 17) + 400u));
        continueIn(kSetNeighbour, g_setNeighbour, rdram, ctx, runtime);
    }

    void show(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (getRegU32(ctx, 31) == 0x00158450u)
            SET_GPR_U32(ctx, 5, 1u);
        continueIn(kShow, g_show, rdram, ctx, runtime);
    }

    // The page starts on the current shape's button; now that is the first row.
    void focus(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (getRegU32(ctx, 31) == 0x00148904u)
            SET_GPR_U32(ctx, 5, READ32(getRegU32(ctx, 4) + 384u));
        continueIn(kFocus, g_focus, rdram, ctx, runtime);
    }

    void changeSetting(int row)
    {
        HostSettings &s = hostSettings();
        switch (row)
        {
        case Aspect:
            setHostAspect(s.aspect == "4:3" ? "16:9" : s.aspect == "16:9" ? "21:9" : s.aspect == "21:9" ? "auto" : "4:3");
            return;
        case Resolution:
            s.resolution = s.resolution >= 6 ? 1 : s.resolution == 4 ? 6 : s.resolution * 2;
            break;
        case Textures:
            s.upscaledTextures = !s.upscaledTextures;
            break;
        case AntiAliasing:
            s.antiAliasing = !s.antiAliasing;
            break;
        case FpsLimit:
            s.fpsLimit = s.fpsLimit < 60 ? 60 : s.fpsLimit < 120 ? 120 : 30;
            break;
        default:
            s.fullscreen = !s.fullscreen;
            break;
        }
        saveHostSettings();
    }

    void displayPressed(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        const uint32_t button = getRegU32(ctx, 5);
        const uint32_t name = READ32(button + 92u) & 0x1fffffffu;
        for (int row = 0; row < RowCount && name != 0u && name < PS2_RAM_SIZE - kTextBytes; ++row)
        {
            if (std::memcmp(rdram + name, kRowNames[row].data(), kRowNames[row].size() * 2u) != 0)
                continue;
            changeSetting(row);
            writeText(rdram, g_text.rows[row], rowText(row));
            SET_GPR_U32(ctx, 4, button);
            SET_GPR_U32(ctx, 5, g_text.rows[row]);
            SET_GPR_S32(ctx, 6, -1);
            continueIn(kSetText, g_setText, rdram, ctx, runtime);
            return;
        }
        SET_GPR_U32(ctx, 2, 1u);
        ctx->pc = getRegU32(ctx, 31);
    }

    void mainMenuPressed(uint8_t *rdram, R5900Context *ctx, PS2Runtime *runtime)
    {
        if (getRegU32(ctx, 5) == READ32(getRegU32(ctx, 4) + 400u))
        {
            requestHostExit();
            SET_GPR_U32(ctx, 2, 1u);
            ctx->pc = getRegU32(ctx, 31);
            return;
        }
        continueIn(kMainMenuPressed, g_mainMenuPressed, rdram, ctx, runtime);
    }
}

void installSettingsMenu(PS2Runtime &runtime)
{
    const auto hook = [&runtime](uint32_t address, Function replacement, Function *original)
    {
        if (original)
            *original = runtime.lookupFunction(address);
        runtime.replaceFunction(address, replacement);
    };
    hook(kParsePage, parsePage, &g_parsePage);
    hook(kSetText, setText, &g_setText);
    hook(kGetString, getString, &g_getString);
    hook(kSetNeighbour, setNeighbour, &g_setNeighbour);
    hook(kShow, show, &g_show);
    hook(kFocus, focus, &g_focus);
    hook(kDisplayPressed, displayPressed, nullptr);
    hook(kMainMenuPressed, mainMenuPressed, &g_mainMenuPressed);
}
