# OpenToon

Plays PlayStation 2 games as native Windows programs. The game's own machine code is translated to C++ and compiled for
the PC (static recompilation), so nothing is emulated instruction by instruction.

You need your own disc image. This repository holds no game files and no code made from them: the launcher makes the PC
version on your computer, from your disc. The logos and artwork it shows also come from your disc.

| Game | Disc | State |
| --- | --- | --- |
| SpongeBob SquarePants Featuring Nicktoons: Globs of Doom | SLUS-21818 | Playable, in progress |
| Nicktoons: Attack of the Toybots | SLUS-21605 | Planned (reaches the first level) |
| Nicktoons: Battle for Volcano Island | SLUS-21469 | Playable, in progress |
| SpongeBob SquarePants: Creature from the Krusty Krab | SLUS-21391 | Playable, in progress |

## Use

Needed: Windows 10 or 11, a graphics card with Vulkan, [Node.js](https://nodejs.org), Git, and Visual Studio 2022 with
"Desktop development with C++" and "C++ Clang tools for Windows".

1. Install OpenToon with the setup program of a release, or unpack its portable zip. From a copy of this repository, run
   `Build launcher.cmd` once instead: it makes `OpenToon.exe`.
2. Start OpenToon, choose your disc image, press Build. It takes a few minutes, once.
3. Press Play. Resolution, upscaled textures, aspect ratio, FPS limit, window and fullscreen can be set in the launcher or in the game under
   Options, Display Settings.

Resolutions go up to 3840x2160. That one draws 32 samples for each pixel of the PlayStation 2 and needs a strong graphics card;
where the card cannot do it, the game uses 2560x1792 instead.

Upscaled textures are optional. The launcher makes them from your disc (Settings, Make upscaled textures) with
[Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN), which it downloads for that. Krusty Krab's letters are not
enlarged as pictures: their outlines are worked out from the disc's own font.

An FPS limit of 120 shows more pictures without changing the speed of the game; it takes a fast processor.

When it starts, the launcher asks GitHub whether there is a newer version, and offers to install it. Afterwards "Update
game" builds the game with it. "Make the textures again" in its settings does the same for the
upscaled textures.

Games, saves (`mc0`) and settings are in `%USERPROFILE%\OpenToon\games`. Xbox and PlayStation controllers work.

## Layout

- `launcher/`: the launcher
- `games/<game>/`: what is specific to a game: disc version, SDK functions, fixes and added menus
- `patches/`: changes to PS2Recomp and paraLLEl-GS, written by `tools/make-patch.sh`
- `tools/port.js`: disc image to finished game, used by the launcher. Next to it: the texture upscaler, what draws the
  textures of the Enhanced setting, the updater and what makes a release
- `dev/`: tools for development: scripted test runs, disassembler, comparisons
- `installer/`, `.github/`: GitHub builds the setup program and the portable zip; a tag like `v0.2.0` makes a release

## Built on

[PS2Recomp](https://github.com/ran-j/PS2Recomp) (GPL-3.0), [paraLLEl-GS](https://github.com/Arntzen-Software/parallel-gs)
(LGPL-3.0) with Granite (MIT), raylib, Dear ImGui, FFmpeg,
Real-ESRGAN (BSD). This project is GPL-3.0, see `LICENSE`.

Not affiliated with Nickelodeon, THQ or Sony.
