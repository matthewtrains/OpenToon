// The launcher: makes the PC version of a game from the player's own disc image (tools/port.js does the work), changes
// its settings and starts it. For testing: --shot <file.png> [--after <seconds>] takes a picture and quits, --select <n> and
// --settings choose what is on screen, --build and --play press that button.
#include "platform.h"
#include "runtime/host_settings.h"

#include <imgui.h>
#include <raylib.h>
#include <rlImGui.h>

#include <algorithm>
#include <cstring>
#include <fstream>
#include <map>
#include <memory>
#include <sstream>

namespace fs = std::filesystem;

namespace
{
    constexpr const char *kName = "OpenToon";
    constexpr ImVec4 kOrange{0.93f, 0.42f, 0.10f, 1.0f};
    constexpr ImVec4 kGreen{0.45f, 0.72f, 0.16f, 1.0f};
    constexpr ImVec4 kRed{0.95f, 0.40f, 0.35f, 1.0f};
    constexpr ImVec4 kGrey{0.62f, 0.62f, 0.66f, 1.0f};

    std::string readText(const fs::path &file)
    {
        std::ifstream stream(file, std::ios::binary);
        return {std::istreambuf_iterator<char>(stream), {}};
    }

    struct Game
    {
        std::string folder;
        std::string title;
        bool playable = false;
        fs::path disc;
        std::string executable;
        std::string version; // of this program when it built the game
        bool textures = false; // the upscaled ones have been made
        bool movies = false;   // and the movies
        bool enhanced = false; // the game has an Enhanced preset, and its textures have been made
        HostSettings settings;
        fs::file_time_type settingsTime{};
        std::unique_ptr<Process> process = std::make_unique<Process>();
        // Pictures from the player's disc. A game has either a logo of its own or one that is part of the background.
        Texture2D background{};
        Texture2D logo{};
        Texture2D tile{};
        bool artTried = false;
        float shown = 0.0f; // how far the background has faded in
    };

    Texture2D loadPicture(const fs::path &file, int enlarge)
    {
        const std::string data = readText(file);
        if (data.empty())
            return {};
        Image image = LoadImageFromMemory(".png", reinterpret_cast<const unsigned char *>(data.data()), static_cast<int>(data.size()));
        if (!image.data)
            return {};
        ImageAlphaPremultiply(&image); // or see-through pixels would tint the edges while resizing
        if (enlarge > 1)
            ImageResize(&image, image.width * enlarge, image.height * enlarge);
        for (int i = 0; i < image.width * image.height; ++i)
        {
            unsigned char *pixel = static_cast<unsigned char *>(image.data) + i * 4;
            for (int c = 0; c < 3 && pixel[3]; ++c)
                pixel[c] = static_cast<unsigned char>(std::min(255, pixel[c] * 255 / pixel[3]));
        }
        Texture2D texture = LoadTextureFromImage(image);
        UnloadImage(image);
        GenTextureMipmaps(&texture);
        SetTextureFilter(texture, TEXTURE_FILTER_TRILINEAR);
        SetTextureWrap(texture, TEXTURE_WRAP_CLAMP);
        return texture;
    }

    ImU32 colour(float r, float g, float b, float a) { return ImGui::GetColorU32(ImVec4{r, g, b, a}); }

    // game.json is flat and written by us: no need for a JSON library
    std::string jsonText(const std::string &json, const std::string &name)
    {
        size_t at = json.find("\"" + name + "\"");
        if (at == std::string::npos || (at = json.find(':', at)) == std::string::npos || (at = json.find('"', at)) == std::string::npos)
            return {};
        std::string value;
        for (++at; at < json.size() && json[at] != '"'; ++at)
        {
            if (json[at] == '\\' && at + 1 < json.size())
                ++at;
            value += json[at];
        }
        return value;
    }

    class Launcher
    {
    public:
        Launcher()
        {
            // The folder with tools/ and games/ is the launcher's own or one above it
            for (m_root = programFolder(); !fs::exists(m_root / "tools" / "port.js") && m_root != m_root.parent_path();)
                m_root = m_root.parent_path();
            m_work = homeFolder() / kName;
            m_version = readText(m_root / "version.txt");
            m_version.erase(std::find_if(m_version.begin(), m_version.end(), [](char c) { return c <= ' '; }), m_version.end());
            checkForUpdate();
            std::error_code error;
            for (const auto &entry : fs::directory_iterator(m_root / "games", error))
            {
                const std::string json = readText(entry.path() / "game.json");
                if (!json.empty())
                    m_games.push_back({narrow(entry.path().filename().wstring()), jsonText(json, "title"), jsonText(json, "status") == "playable"});
            }
            std::stable_sort(m_games.begin(), m_games.end(), [](const Game &a, const Game &b) { return a.playable > b.playable; });
            loadDiscs();
            for (Game &game : m_games)
            {
                refresh(game);
                loadArt(game);
            }
            // Disc images next to the launcher are found without asking
            for (const auto &entry : fs::directory_iterator(m_root, error))
                if (entry.path().extension() == L".iso" || entry.path().extension() == L".ISO")
                    m_unknownDiscs.push_back(entry.path());
            if (m_games.empty())
                m_message = "The folders \"tools\" and \"games\" that belong to the launcher are missing.";
        }

        void addDisc(const fs::path &disc)
        {
            m_unknownDiscs.push_back(disc);
            m_selectFound = true;
            m_message.clear();
        }

        void build()
        {
            runBuilder({});
        }

        // port.js with the chosen game's disc; its lines are read in update()
        void runBuilder(const std::vector<std::wstring> &options)
        {
            Game &game = m_games[m_selected];
            if (m_builder.running() || game.disc.empty())
                return;
            m_message.clear();
            m_log.clear();
            m_step = "Starting";
            m_progress = 0.0f;
            m_building = m_selected;
            std::error_code error;
            fs::create_directories(m_work, error);
            std::vector<std::wstring> command{L"node.exe", (m_root / "tools" / "port.js").wstring(), game.disc.wstring()};
            command.insert(command.end(), options.begin(), options.end());
            command.push_back(m_work.wstring());
            if (!m_builder.start(command, m_root))
                failed("Node.js is needed for this, and it was not found.");
        }

        // Takes the game's textures from the disc and enlarges them, once
        void makeTextures()
        {
            runBuilder({L"--textures"});
        }

        void play()
        {
            Game &game = m_games[m_selected];
            if (!built(game) || game.process->running())
                return;
            const fs::path folder = installed(game);
            if (!fs::exists(game.disc))
                m_message = "The disc image is no longer where it was. Choose it again.";
            else if (!game.process->start({(folder / "game.exe").wstring(), (folder / game.executable).wstring(), L"--iso", game.disc.wstring()}, folder, folder / "log.txt"))
                m_message = "The game could not be started.";
        }

        void update()
        {
            identifyDiscs();
            fetchArt();
            followUpdate();
            for (const std::string &line : m_builder.takeLines())
                buildLine(line);
            if (m_building >= 0 && !m_builder.running())
            {
                for (const std::string &line : m_builder.takeLines())
                    buildLine(line);
                if (m_building >= 0 && m_builder.exitCode() != 0 && m_message.empty())
                    failed("The build ended unexpectedly.");
                if (m_building >= 0)
                    refresh(m_games[m_building]);
                m_building = -1;
            }
            // The game's own settings page changes the same file
            for (Game &game : m_games)
            {
                std::error_code error;
                const auto time = fs::last_write_time(installed(game) / "settings.ini", error);
                if (!error && time != game.settingsTime)
                    refresh(game);
            }
        }

        void draw(float scale)
        {
            const ImGuiViewport *view = ImGui::GetMainViewport();
            ImGui::SetNextWindowPos(view->Pos);
            ImGui::SetNextWindowSize(view->Size);
            ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, {0.0f, 0.0f});
            ImGui::Begin("launcher", nullptr, ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoSavedSettings | ImGuiWindowFlags_NoBringToFrontOnFocus);
            ImGui::PopStyleVar();
            const float side = kSide * scale;
            drawBackground({view->Pos.x + side, view->Pos.y}, {view->Size.x - side, view->Size.y}, scale);

            ImDrawList *draw = ImGui::GetWindowDrawList();
            draw->AddRectFilled(view->Pos, {view->Pos.x + side, view->Pos.y + view->Size.y}, colour(0.055f, 0.055f, 0.075f, 1.0f));
            ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, {22.0f * scale, 18.0f * scale});
            ImGui::BeginChild("games", {side, 0.0f}, ImGuiChildFlags_AlwaysUseWindowPadding);
            ImGui::PushFont(m_heavy, 38.0f * scale);
            ImGui::TextUnformatted("Open");
            ImGui::SameLine(0.0f, 0.0f);
            ImGui::TextColored(kOrange, "Toon");
            ImGui::PopFont();
            drawVersion(scale);
            ImGui::Dummy({0.0f, 2.0f * scale});
            for (int i = 0; i < static_cast<int>(m_games.size()); ++i)
                drawCard(i, scale);
            ImGui::EndChild();
            ImGui::SameLine(0.0f, 0.0f);
            ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, {30.0f * scale, 24.0f * scale});
            ImGui::BeginChild("game", {0.0f, 0.0f}, ImGuiChildFlags_AlwaysUseWindowPadding, ImGuiWindowFlags_NoScrollbar | ImGuiWindowFlags_NoScrollWithMouse);
            if (!m_games.empty())
                drawGame(m_games[m_selected], scale);
            else
                drawMessage();
            ImGui::EndChild();
            ImGui::PopStyleVar(2);
            ImGui::End();
        }

        bool finished() const { return m_finished; } // the new version has been started
        void setHeavyFont(ImFont *font) { m_heavy = font; }
        void select(int index) { m_selected = std::clamp(index, 0, std::max(0, static_cast<int>(m_games.size()) - 1)); }
        void openSettings() { m_showSettings = true; }

    private:
        fs::path installed(const Game &game) const { return m_work / "games" / widen(game.folder); }
        bool built(const Game &game) const { return !game.executable.empty(); }

        static constexpr float kSide = 300.0f;

        void checkForUpdate()
        {
            const bool started = m_updater.start({L"node.exe", (m_root / "tools" / "update.js").wstring(), L"--check"}, m_root);
            m_updateState = started ? "Checking for updates..." : "Could not check for updates";
        }

        void followUpdate()
        {
            for (const std::string &line : m_updater.takeLines())
            {
                if (line.starts_with("@update "))
                    m_newVersion = line.substr(8);
                else if (line == "@current")
                    m_updateState = "Up to date";
                else if (line == "@unreachable")
                    m_updateState = "Could not check for updates";
                else if (line.starts_with("@progress "))
                    m_updateProgress = std::strtof(line.c_str() + 10, nullptr);
                else if (line.starts_with("@error ") && m_updating)
                    m_message = line.substr(7);
                else if (line.starts_with("@updated "))
                {
                    openFile(m_root / "OpenToon.exe");
                    m_finished = true;
                }
            }
            m_updating = m_updating && m_updater.running();
        }

        // The version below the name, or the way to a newer one
        void drawVersion(float scale)
        {
            const float width = ImGui::GetContentRegionAvail().x;
            if (m_updating)
                ImGui::ProgressBar(m_updateProgress, {width, 34.0f * scale}, "Updating");
            else if (!m_newVersion.empty())
            {
                ImGui::PushStyleColor(ImGuiCol_Button, kOrange);
                ImGui::BeginDisabled(m_builder.running());
                if (ImGui::Button(("Update to version " + m_newVersion).c_str(), {width, 34.0f * scale}))
                {
                    m_message.clear();
                    m_updateProgress = 0.0f;
                    m_updating = m_updater.start({L"node.exe", (m_root / "tools" / "update.js").wstring(), L"--install"}, m_root);
                }
                ImGui::EndDisabled();
                ImGui::PopStyleColor();
            }
            else
            {
                ImGui::PushFont(nullptr, 14.0f * scale);
                ImGui::TextColored(kGrey, "Version %s", m_version.c_str());
                ImGui::TextColored(kGrey, "%s", m_updateState.c_str());
                if (!m_updater.running())
                {
                    ImGui::SameLine();
                    if (ImGui::TextLink("Check again"))
                        checkForUpdate();
                }
                ImGui::PopFont();
            }
        }

        void loadArt(Game &game)
        {
            const fs::path folder = m_work / "art" / widen(game.folder);
            std::error_code error;
            if (!fs::exists(folder / "background.png", error))
                return;
            game.background = loadPicture(folder / "background.png", 2);
            game.logo = loadPicture(folder / "logo.png", 2);
            game.tile = loadPicture(folder / "tile.png", 1);
        }

        // One disc at a time, and only once per start: a game without pictures still works
        void fetchArt()
        {
            if (m_artist.running())
                return;
            if (m_drawing >= 0)
            {
                loadArt(m_games[m_drawing]);
                m_drawing = -1;
            }
            for (int i = 0; i < static_cast<int>(m_games.size()) && m_drawing < 0; ++i)
                if (Game &game = m_games[i]; !game.artTried && !game.background.id && !game.disc.empty())
                {
                    game.artTried = true;
                    if (m_artist.start({L"node.exe", (m_root / "tools" / "port.js").wstring(), game.disc.wstring(), L"--art", m_work.wstring()}, m_root))
                        m_drawing = i;
                }
        }

        void drawBackground(ImVec2 at, ImVec2 size, float scale)
        {
            ImDrawList *draw = ImGui::GetWindowDrawList();
            const ImVec2 end{at.x + size.x, at.y + size.y};
            draw->AddRectFilledMultiColor(at, end, colour(0.20f, 0.14f, 0.30f, 1), colour(0.32f, 0.16f, 0.12f, 1), colour(0.07f, 0.06f, 0.09f, 1), colour(0.07f, 0.06f, 0.09f, 1));
            const float step = ImGui::GetIO().DeltaTime * 4.0f;
            draw->PushClipRect(at, end, true);
            for (int pass = 0; pass < 2; ++pass) // the chosen game's picture on top of the one that fades out
                for (int i = 0; i < static_cast<int>(m_games.size()); ++i)
                {
                    Game &game = m_games[i];
                    if (!game.background.id || (i == m_selected) != (pass == 1))
                        continue;
                    game.shown = std::clamp(game.shown + (pass ? step : -step), 0.0f, 1.0f);
                    if (game.shown <= 0.0f)
                        continue;
                    // A picture with the logo in it is shown at its full width, others fill the space from the left
                    const float fit = size.x / game.background.width;
                    const float zoom = game.logo.id ? std::max(fit, size.y / game.background.height) : fit;
                    const ImVec2 corner{at.x + game.background.width * zoom, at.y + game.background.height * zoom};
                    draw->AddImage(ImTextureID(game.background.id), at, corner, {0, 0}, {1, 1}, colour(1, 1, 1, game.shown));
                    if (corner.y < end.y)
                    {
                        draw->AddRectFilledMultiColor({at.x, corner.y - 160.0f * scale}, corner, colour(0.05f, 0.05f, 0.07f, 0), colour(0.05f, 0.05f, 0.07f, 0), colour(0.05f, 0.05f, 0.07f, game.shown), colour(0.05f, 0.05f, 0.07f, game.shown));
                        draw->AddRectFilled({at.x, corner.y}, end, colour(0.05f, 0.05f, 0.07f, game.shown));
                    }
                }
            const float shade = std::min(330.0f * scale, size.y * 0.6f);
            draw->AddRectFilledMultiColor({at.x, end.y - shade}, end, colour(0.03f, 0.03f, 0.05f, 0), colour(0.03f, 0.03f, 0.05f, 0), colour(0.03f, 0.03f, 0.05f, 0.95f), colour(0.03f, 0.03f, 0.05f, 0.95f));
            draw->AddRectFilledMultiColor(at, {at.x + 26.0f * scale, end.y}, colour(0, 0, 0, 0.45f), colour(0, 0, 0, 0), colour(0, 0, 0, 0), colour(0, 0, 0, 0.45f));
            draw->PopClipRect();
        }

        void failed(const std::string &message)
        {
            m_message = message;
            m_building = -1;
        }

        void refresh(Game &game)
        {
            std::error_code error;
            const fs::path folder = installed(game);
            const std::string json = readText(folder / "game.json");
            game.version = jsonText(json, "version");
            game.textures = fs::exists(folder / "textures.pack", error);
            game.movies = fs::exists(folder / "movies", error);
            game.enhanced = fs::exists(folder / "enhanced.pack", error);
            game.executable = fs::exists(folder / "game.exe", error) ? jsonText(json, "executable") : "";
            if (game.disc.empty() && !json.empty())
                game.disc = widen(jsonText(json, "disc"));
            game.settings = loadHostSettings(folder / "settings.ini");
            game.settingsTime = fs::last_write_time(folder / "settings.ini", error);
        }

        void loadDiscs()
        {
            std::ifstream file(m_work / "discs.txt");
            for (std::string line; std::getline(file, line);)
                for (Game &game : m_games)
                    if (line.starts_with(game.folder + "="))
                        if (const fs::path disc = widen(line.substr(game.folder.size() + 1)); fs::exists(disc))
                            game.disc = disc;
        }

        void saveDiscs() const
        {
            std::error_code error;
            fs::create_directories(m_work, error);
            std::ofstream file(m_work / "discs.txt");
            for (const Game &game : m_games)
                if (!game.disc.empty())
                    file << game.folder << "=" << narrow(game.disc.wstring()) << "\n";
        }

        void identifyDiscs()
        {
            if (m_identifier.running())
                return;
            if (!m_identifying.empty())
            {
                for (const std::string &line : m_identifier.takeLines())
                {
                    if (line.starts_with("@error ") && m_selectFound && m_found < 0)
                        m_message = line.substr(7);
                    if (!line.starts_with("@game "))
                        continue;
                    for (int i = 0; i < static_cast<int>(m_games.size()); ++i)
                        if (m_games[i].folder == line.substr(6) && (m_selectFound || m_games[i].disc.empty()))
                        {
                            m_games[i].disc = m_identifying;
                            m_found = i;
                            saveDiscs();
                        }
                }
                if (m_selectFound && m_found >= 0)
                    m_selected = m_found;
                m_identifying.clear();
                m_selectFound = m_selectFound && !m_unknownDiscs.empty();
            }
            if (m_unknownDiscs.empty())
                return;
            m_identifying = m_unknownDiscs.back();
            m_unknownDiscs.pop_back();
            m_found = -1;
            if (!m_identifier.start({L"node.exe", (m_root / "tools" / "port.js").wstring(), m_identifying.wstring()}, m_root))
            {
                m_message = "Node.js is needed, and it was not found. Install it from nodejs.org.";
                m_unknownDiscs.clear();
                m_identifying.clear();
            }
        }

        void buildLine(const std::string &line)
        {
            if (line.starts_with("@step "))
                m_step = line.substr(6), m_progress = 0.0f;
            else if (line.starts_with("@progress "))
                m_progress = std::strtof(line.c_str() + 10, nullptr);
            else if (line.starts_with("@error "))
                m_message = line.substr(7);
            else if (line.starts_with("@done "))
                m_step = "Done";
            else
                m_log.push_back(line);
            if (m_log.size() > 2000)
                m_log.erase(m_log.begin(), m_log.begin() + 500);
        }

        void drawCard(int index, float scale)
        {
            Game &game = m_games[index];
            ImGui::PushID(index);
            const ImVec2 at = ImGui::GetCursorScreenPos();
            // All games fit without scrolling, whatever the window's height
            const float room = (ImGui::GetWindowPos().y + ImGui::GetWindowHeight() - 18.0f * scale - at.y) / static_cast<float>(m_games.size() - index);
            const ImVec2 size{ImGui::GetContentRegionAvail().x, std::clamp(room - 12.0f * scale, 84.0f * scale, 142.0f * scale)};
            if (ImGui::InvisibleButton("card", size))
                m_selected = index, m_message.clear(), m_showSettings = false;
            const bool chosen = m_selected == index;
            const bool hovered = ImGui::IsItemHovered();
            ImDrawList *draw = ImGui::GetWindowDrawList();
            const ImVec2 end{at.x + size.x, at.y + size.y};
            const float round = 10.0f * scale;
            const float strip = 28.0f * scale;
            const float light = chosen || hovered ? 1.0f : 0.62f;
            draw->AddRectFilled(at, end, colour(0.13f, 0.12f, 0.17f, 1), round);
            if (const Texture2D &picture = game.tile.id ? game.tile : game.background; picture.id)
            {
                // Cut to the card's shape, from the middle
                const float want = size.x / (size.y - strip), have = static_cast<float>(picture.width) / picture.height;
                const float u = std::min(1.0f, want / have) * 0.5f, v = std::min(1.0f, have / want) * 0.5f;
                const float dim = light * (game.logo.id ? 0.55f : 1.0f);
                draw->AddImageRounded(ImTextureID(picture.id), at, {end.x, end.y - strip}, {0.5f - u, 0.5f - v}, {0.5f + u, 0.5f + v}, colour(dim, dim, dim, 1), round, ImDrawFlags_RoundCornersTop);
            }
            const ImVec2 middle{at.x + size.x * 0.5f, at.y + (size.y - strip) * 0.5f};
            if (game.logo.id)
            {
                const float zoom = std::min((size.x - 24.0f * scale) / game.logo.width, (size.y - strip - 8.0f * scale) / game.logo.height);
                const ImVec2 half{game.logo.width * zoom * 0.5f, game.logo.height * zoom * 0.5f};
                draw->AddImage(ImTextureID(game.logo.id), {middle.x - half.x, middle.y - half.y}, {middle.x + half.x, middle.y + half.y}, {0, 0}, {1, 1}, colour(light, light, light, 1));
            }
            else if (!game.background.id)
            {
                const float wrap = size.x - 28.0f * scale;
                const ImVec2 text = ImGui::CalcTextSize(game.title.c_str(), nullptr, false, wrap);
                draw->AddText(nullptr, 0.0f, {at.x + 14.0f * scale, middle.y - text.y * 0.5f}, ImGui::GetColorU32(ImGuiCol_Text), game.title.c_str(), nullptr, wrap);
            }
            const bool ready = built(game) && game.playable;
            const char *state = game.process->running() ? "Running" : !game.playable ? "Planned" : m_building == index ? "Building..." : ready ? "Ready to play" : game.disc.empty() ? "Needs your disc image" : "Ready to build";
            const float line = end.y - strip * 0.5f;
            draw->AddCircleFilled({at.x + 18.0f * scale, line}, 4.0f * scale, ImGui::GetColorU32(ready ? kGreen : game.playable ? kOrange : kGrey));
            draw->AddText(nullptr, 16.0f * scale, {at.x + 30.0f * scale, line - 11.0f * scale}, ImGui::GetColorU32(chosen ? ImVec4{1, 1, 1, 1} : kGrey), state);
            if (chosen || hovered)
                draw->AddRect(at, end, ImGui::GetColorU32(chosen ? kOrange : kGrey), round, 0, (chosen ? 3.0f : 1.5f) * scale);
            ImGui::PopID();
            ImGui::Dummy({0.0f, 12.0f * scale - ImGui::GetStyle().ItemSpacing.y * 2.0f});
        }

        void drawGame(Game &game, float scale)
        {
            const ImVec2 corner = ImGui::GetWindowPos();
            const ImVec2 size = ImGui::GetWindowSize();
            const float pad = 30.0f * scale;
            const float buttons = size.y - 118.0f * scale;
            ImDrawList *draw = ImGui::GetWindowDrawList();
            if (game.logo.id)
            {
                const float zoom = std::min(size.x * 0.44f / game.logo.width, size.y * 0.46f / game.logo.height);
                const ImVec2 end{corner.x + size.x - pad, corner.y + 20.0f * scale + game.logo.height * zoom};
                draw->AddImage(ImTextureID(game.logo.id), {end.x - game.logo.width * zoom, corner.y + 20.0f * scale}, end, {0, 0}, {1, 1}, colour(1, 1, 1, game.shown));
            }
            else if (!game.background.id)
            {
                ImGui::PushFont(m_heavy, 34.0f * scale);
                ImGui::TextWrapped("%s", game.title.c_str());
                ImGui::PopFont();
            }

            const bool building = m_building >= 0 && &m_games[m_building] == &game;
            if (!m_message.empty())
            {
                const float wrap = size.x - pad * 2.0f - 32.0f * scale;
                const float height = ImGui::CalcTextSize(m_message.c_str(), nullptr, false, wrap).y + 24.0f * scale;
                ImGui::SetCursorPos({pad, buttons - height - 16.0f * scale});
                beginPanel("message", {size.x - pad * 2.0f, height}, scale);
                drawMessage();
                endPanel();
            }
            else if (building && m_showLog)
            {
                ImGui::SetCursorPos({pad, 24.0f * scale});
                beginPanel("log", {size.x - pad * 2.0f, buttons - 78.0f * scale}, scale, ImGuiWindowFlags_HorizontalScrollbar);
                for (const std::string &line : m_log)
                    ImGui::TextUnformatted(line.c_str());
                if (ImGui::GetScrollY() >= ImGui::GetScrollMaxY() - 60.0f)
                    ImGui::SetScrollHereY(1.0f);
                endPanel();
            }
            else if (m_showSettings && built(game) && !building)
            {
                const float height = 300.0f * scale;
                ImGui::SetCursorPos({pad, buttons - height - 16.0f * scale});
                beginPanel("settings", {size.x - pad * 2.0f, height}, scale);
                drawSettings(game, scale);
                endPanel();
            }

            const float big = 56.0f * scale;
            const auto bigButton = [&](const char *label, bool enabled)
            {
                ImGui::PushStyleColor(ImGuiCol_Button, kOrange);
                ImGui::BeginDisabled(!enabled);
                ImGui::PushFont(m_heavy, 25.0f * scale);
                const bool pressed = ImGui::Button(label, {210.0f * scale, big});
                ImGui::PopFont();
                ImGui::EndDisabled();
                ImGui::PopStyleColor();
                return pressed;
            };
            const char *note = "";
            ImGui::SetCursorPos({pad, buttons});
            if (building)
            {
                ImGui::SetCursorPos({pad, buttons - 34.0f * scale});
                ImGui::TextUnformatted(m_step.c_str());
                ImGui::SetCursorPos({pad, buttons});
                ImGui::ProgressBar(m_progress, {size.x - pad * 2.0f - 210.0f * scale, big});
                ImGui::SameLine();
                if (ImGui::Button("Details", {95.0f * scale, big}))
                    m_showLog = !m_showLog;
                ImGui::SameLine();
                if (ImGui::Button("Stop", {95.0f * scale, big}))
                {
                    m_builder.stop();
                    failed("Stopped. It continues from here the next time.");
                }
            }
            else if (!game.playable)
                note = "There is no PC version of this game yet. It is planned.";
            else if (built(game))
            {
                if (bigButton(game.process->running() ? "Running" : "Play", !game.process->running()))
                    play();
                ImGui::SameLine();
                if (ImGui::Button("Settings", {120.0f * scale, big}))
                    m_showSettings = !m_showSettings, m_message.clear();
                ImGui::SameLine();
                ImGui::BeginDisabled(game.process->running() || m_builder.running());
                if (ImGui::Button(game.version == m_version ? "Build again" : "Update game", {130.0f * scale, big}))
                    build();
                ImGui::EndDisabled();
            }
            else
            {
                if (bigButton("Build", !game.disc.empty() && !m_builder.running()))
                    build();
                ImGui::SameLine(0.0f, 18.0f * scale);
                ImGui::PushTextWrapPos(size.x - pad);
                ImGui::TextUnformatted("Turns your disc image into a Windows program, on this computer.\nThis takes a few minutes, once.");
                ImGui::PopTextWrapPos();
            }
            if (*note)
            {
                ImGui::PushFont(nullptr, 21.0f * scale);
                ImGui::SetCursorPos({pad, buttons + 16.0f * scale});
                ImGui::TextUnformatted(note);
                ImGui::PopFont();
            }

            ImGui::SetCursorPos({pad, size.y - 48.0f * scale});
            ImGui::BeginDisabled(m_builder.running());
            if (ImGui::Button(game.disc.empty() ? "Choose disc image..." : "Change disc...", {0.0f, 30.0f * scale}))
                if (const fs::path disc = chooseDisc(GetWindowHandle()); !disc.empty())
                    addDisc(disc);
            ImGui::EndDisabled();
            ImGui::SameLine(0.0f, 12.0f * scale);
            ImGui::SetCursorPosY(size.y - 48.0f * scale);
            ImGui::TextColored({0.78f, 0.78f, 0.82f, 1.0f}, "%s", game.disc.empty() ? "or drop the image of your own disc on this window" : narrow(game.disc.filename().wstring()).c_str());
        }

        void beginPanel(const char *name, ImVec2 size, float scale, ImGuiWindowFlags flags = 0)
        {
            ImGui::PushStyleColor(ImGuiCol_ChildBg, {0.05f, 0.05f, 0.075f, 0.90f});
            ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, {16.0f * scale, 12.0f * scale});
            ImGui::PushStyleVar(ImGuiStyleVar_ChildRounding, 10.0f * scale);
            ImGui::BeginChild(name, size, ImGuiChildFlags_AlwaysUseWindowPadding, flags);
        }

        void endPanel()
        {
            ImGui::EndChild();
            ImGui::PopStyleVar(2);
            ImGui::PopStyleColor();
        }

        void drawSettings(Game &game, float scale)
        {
            HostSettings &set = game.settings;
            bool changed = false;
            const float width = (ImGui::GetContentRegionAvail().x - 24.0f * scale) * 0.5f;
            const ImVec2 start = ImGui::GetCursorPos();
            int cell = 0;
            const auto place = [&](const char *label)
            {
                ImGui::SetCursorPos({start.x + (cell % 2) * (width + 24.0f * scale), start.y + (cell / 2) * 68.0f * scale});
                ++cell;
                ImGui::BeginGroup();
                ImGui::PushFont(nullptr, 15.0f * scale);
                ImGui::TextColored(kGrey, "%s", label);
                ImGui::PopFont();
                ImGui::SetNextItemWidth(width);
            };
            const auto choice = [&](const char *label, std::initializer_list<const char *> names, int current)
            {
                int picked = -1;
                place(label);
                if (ImGui::BeginCombo(("##" + std::string(label)).c_str(), current >= 0 ? names.begin()[current] : "Custom"))
                {
                    for (int i = 0; i < static_cast<int>(names.size()); ++i)
                        if (ImGui::Selectable(names.begin()[i], i == current))
                            picked = i;
                    ImGui::EndCombo();
                }
                ImGui::EndGroup();
                changed |= picked >= 0;
                return picked;
            };
            if (const int i = choice("Resolution", {"640 x 448 (PlayStation 2)", "1280 x 896", "2560 x 1792", "3840 x 2160 (4K, needs a strong graphics card)"},
                                     set.resolution >= 6 ? 3 : set.resolution >= 4 ? 2 : set.resolution - 1); i >= 0)
                set.resolution = i == 3 ? 6 : 1 << i;
            constexpr const char *kAspects[] = {"4:3", "16:9", "21:9", "auto"};
            const auto aspect = std::find(std::begin(kAspects), std::end(kAspects), set.aspect);
            if (const int i = choice("Aspect ratio", {"4:3 (PlayStation 2)", "16:9", "21:9", "Same as the window"}, aspect == std::end(kAspects) ? -1 : static_cast<int>(aspect - kAspects)); i >= 0)
                set.aspect = kAspects[i];
            if (const int i = choice("FPS limit", {"30", "60 (PlayStation 2)", "120"}, set.fpsLimit == 30 ? 0 : set.fpsLimit == 60 ? 1 : set.fpsLimit == 120 ? 2 : -1); i >= 0)
                set.fpsLimit = i == 0 ? 30 : i * 60;
            constexpr int kWindows[][2] = {{1280, 720}, {1600, 900}, {1920, 1080}, {2560, 1440}, {3840, 2160}};
            int window = -1;
            for (int i = 0; i < static_cast<int>(std::size(kWindows)); ++i)
                if (set.windowWidth == kWindows[i][0] && set.windowHeight == kWindows[i][1])
                    window = i;
            if (const int i = choice("Window size", {"1280 x 720", "1600 x 900", "1920 x 1080", "2560 x 1440", "3840 x 2160"}, window); i >= 0)
                set.windowWidth = kWindows[i][0], set.windowHeight = kWindows[i][1];
            const std::string screen = set.monitor == 0 ? "Automatic" : "Monitor " + std::to_string(set.monitor);
            place("Monitor");
            if (ImGui::BeginCombo("##Monitor", screen.c_str()))
            {
                for (int i = 0; i <= GetMonitorCount(); ++i)
                    if (ImGui::Selectable(i == 0 ? "Automatic" : ("Monitor " + std::to_string(i) + (i == 1 ? " (leftmost)" : "")).c_str(), i == set.monitor))
                        set.monitor = i, changed = true;
                ImGui::EndCombo();
            }
            ImGui::EndGroup();
            place(game.process->running() ? "Changes apply the next time the game starts" : "Display");
            changed |= ImGui::Checkbox("Fullscreen (F11)", &set.fullscreen);
            ImGui::SameLine(0.0f, 24.0f * scale);
            changed |= ImGui::Checkbox("Anti-aliasing", &set.antiAliasing);
            ImGui::EndGroup();
            place("Textures");
            if (game.textures)
                changed |= ImGui::Checkbox(game.movies ? "Upscaled textures and movies" : "Upscaled textures", &set.upscaledTextures);
            if (game.textures && game.enhanced)
            {
                ImGui::BeginDisabled(!set.upscaledTextures);
                changed |= ImGui::Checkbox("Enhanced graphics (first level, in progress)", &set.enhanced);
                ImGui::EndDisabled();
            }
            if (!game.textures)
            {
                ImGui::BeginDisabled(m_builder.running() || game.disc.empty() || game.process->running());
                if (ImGui::Button("Make upscaled textures", {width, 0.0f}))
                    makeTextures();
                ImGui::EndDisabled();
            }
            ImGui::EndGroup();
            if (!game.textures)
            {
                place("");
                ImGui::PushTextWrapPos(ImGui::GetCursorPosX() + width);
                ImGui::TextColored(kGrey, "From your disc, once. Needs up to 5 GB of space while it works, up to 3 GB after.");
                ImGui::PopTextWrapPos();
                ImGui::EndGroup();
            }
            else
            {
                // A newer version may make them better.
                place("After an update");
                ImGui::BeginDisabled(m_builder.running() || game.disc.empty() || game.process->running());
                if (ImGui::Button("Make the textures again", {width, 0.0f}))
                    makeTextures();
                ImGui::EndDisabled();
                ImGui::EndGroup();
            }
            if (changed)
            {
                saveHostSettings(installed(game) / "settings.ini", set);
                refresh(game);
            }
        }

        void drawMessage()
        {
            if (m_message.empty())
                return;
            ImGui::PushStyleColor(ImGuiCol_Text, kRed);
            ImGui::TextWrapped("%s", m_message.c_str());
            ImGui::PopStyleColor();
        }

        fs::path m_root;
        fs::path m_work;
        std::vector<Game> m_games;
        int m_selected = 0;
        int m_building = -1;
        int m_found = -1;
        bool m_selectFound = false;
        std::vector<fs::path> m_unknownDiscs;
        fs::path m_identifying;
        std::string m_message;
        std::string m_step;
        float m_progress = 0.0f;
        std::vector<std::string> m_log;
        ImFont *m_heavy = nullptr;
        bool m_showSettings = false;
        bool m_showLog = false;
        int m_drawing = -1; // the game whose pictures are being fetched
        Process m_artist;
        Process m_identifier;
        Process m_builder;
        Process m_updater;
        std::string m_version;
        std::string m_newVersion;
        std::string m_updateState;
        float m_updateProgress = 0.0f;
        bool m_updating = false;
        bool m_finished = false;
    };

    ImFont *style(float scale) // returns the heavy font
    {
        ImGui::StyleColorsDark();
        ImGuiStyle &look = ImGui::GetStyle();
        look.WindowPadding = {28.0f, 22.0f};
        look.FramePadding = {12.0f, 7.0f};
        look.ItemSpacing = {10.0f, 9.0f};
        look.FrameRounding = 6.0f;
        look.ChildRounding = 6.0f;
        look.PopupRounding = 6.0f;
        look.WindowBorderSize = 0.0f;
        look.Colors[ImGuiCol_WindowBg] = {0.09f, 0.09f, 0.11f, 1.0f};
        look.Colors[ImGuiCol_FrameBg] = {0.15f, 0.15f, 0.18f, 1.0f};
        look.Colors[ImGuiCol_FrameBgHovered] = look.Colors[ImGuiCol_HeaderHovered] = {0.21f, 0.21f, 0.25f, 1.0f};
        look.Colors[ImGuiCol_Header] = {0.24f, 0.20f, 0.18f, 1.0f};
        look.Colors[ImGuiCol_Button] = {0.22f, 0.22f, 0.27f, 1.0f};
        look.Colors[ImGuiCol_ButtonHovered] = {0.98f, 0.52f, 0.20f, 1.0f};
        look.Colors[ImGuiCol_ButtonActive] = {0.80f, 0.34f, 0.06f, 1.0f};
        look.Colors[ImGuiCol_CheckMark] = look.Colors[ImGuiCol_PlotHistogram] = kOrange;
        look.ScaleAllSizes(scale);
        ImGuiIO &io = ImGui::GetIO();
        io.IniFilename = nullptr;
        if (FileExists("C:/Windows/Fonts/segoeui.ttf"))
        {
            io.Fonts->Clear(); // the built-in font would come first
            io.Fonts->AddFontFromFileTTF("C:/Windows/Fonts/segoeui.ttf", 18.0f * scale);
        }
        look.FontSizeBase = 18.0f * scale;
        return FileExists("C:/Windows/Fonts/seguibl.ttf") ? io.Fonts->AddFontFromFileTTF("C:/Windows/Fonts/seguibl.ttf", 18.0f * scale) : nullptr;
    }
}

int main(int argc, char **argv)
{
    std::string shot;
    double shotTime = 3.0;
    bool pressBuild = false;
    bool pressPlay = false;
    bool settingsOpen = false;
    int chosen = 0;
    for (int i = 1; i < argc; ++i)
    {
        const std::string option = argv[i];
        if (option == "--shot" && i + 1 < argc)
            shot = argv[++i];
        else if (option == "--after" && i + 1 < argc)
            shotTime = std::atof(argv[++i]);
        else if (option == "--select" && i + 1 < argc)
            chosen = std::atoi(argv[++i]);
        settingsOpen |= option == "--settings";
        pressBuild |= option == "--build";
        pressPlay |= option == "--play";
    }

    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE | FLAG_WINDOW_HIDDEN | FLAG_VSYNC_HINT);
    InitWindow(1180, 720, kName);
    const float scale = GetWindowScaleDPI().x;
    SetWindowSize(static_cast<int>(1180 * scale), static_cast<int>(720 * scale));
    SetWindowMinSize(static_cast<int>(900 * scale), static_cast<int>(600 * scale));
    const int screen = GetCurrentMonitor();
    const Vector2 corner = GetMonitorPosition(screen);
    SetWindowPosition(static_cast<int>(corner.x) + (GetMonitorWidth(screen) - GetScreenWidth()) / 2, static_cast<int>(corner.y) + (GetMonitorHeight(screen) - GetScreenHeight()) / 2);
    ClearWindowState(FLAG_WINDOW_HIDDEN);
    SetExitKey(KEY_NULL);
    rlImGuiBeginInitImGui();
    ImFont *heavy = style(scale);
    rlImGuiEndInitImGui();

    {
        Launcher launcher;
        launcher.setHeavyFont(heavy);
        if (settingsOpen)
            launcher.openSettings();
        launcher.select(chosen);
        while (!WindowShouldClose() && !launcher.finished())
        {
            if (IsFileDropped())
            {
                const FilePathList files = LoadDroppedFiles();
                for (unsigned i = 0; i < files.count; ++i)
                    launcher.addDisc(widen(files.paths[i]));
                UnloadDroppedFiles(files);
            }
            launcher.update();
            if (GetTime() > 1.5 && (pressBuild || pressPlay))
            {
                pressBuild ? launcher.build() : launcher.play();
                pressBuild = pressPlay = false;
            }
            BeginDrawing();
            ClearBackground({23, 23, 28, 255});
            rlImGuiBegin();
            launcher.draw(scale);
            rlImGuiEnd();
            EndDrawing();
            if (!shot.empty() && GetTime() > shotTime)
            {
                Image image = LoadImageFromScreen();
                ExportImage(image, shot.c_str());
                UnloadImage(image);
                break;
            }
        }
    }
    rlImGuiShutdown();
    CloseWindow();
    return 0;
}
