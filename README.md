# OpenToon (working title)

Plays PlayStation 2 games as native Windows programs. The game's own machine code is translated to C++ and compiled for
the PC (static recompilation), so nothing is emulated instruction by instruction.

You need your own disc image. This repository holds no game files and no code made from them: the launcher makes the PC
version on your computer, from your disc. The logos and artwork it shows also come from your disc.

| Game | Disc | State |
| --- | --- | --- |
| SpongeBob SquarePants Featuring Nicktoons: Globs of Doom | SLUS-21818 | Playable, in progress |
| Nicktoons: Attack of the Toybots | SLUS-21605 | Planned |
| Nicktoons: Battle for Volcano Island | SLUS-21469 | Planned |
| SpongeBob SquarePants: Creature from the Krusty Krab | SLUS-21391 | Planned |

## Use

Needed: Windows 10 or 11, a graphics card with Vulkan, [Node.js](https://nodejs.org), Git, and Visual Studio 2022 with
"Desktop development with C++" and "C++ Clang tools for Windows".

1. Run `Build launcher.cmd` once. It makes `OpenToon.exe`.
2. Start `OpenToon.exe`, choose your disc image, press Build. It takes a few minutes, once.
3. Press Play. Resolution, aspect ratio, FPS limit, window and fullscreen can be set in the launcher or in the game under
   Options, Display Settings.

Games, saves (`mc0`) and settings are in `%USERPROFILE%\OpenToon\games`. Xbox and PlayStation controllers work.

## Layout

- `launcher/`: the launcher
- `games/<game>/`: what is specific to a game: disc version, SDK functions, fixes and added menus
- `patches/`: changes to PS2Recomp, written by `tools/make-patch.sh`
- `tools/port.js`: disc image to finished game, used by the launcher. The other tools are for development.

## Built on

[PS2Recomp](https://github.com/ran-j/PS2Recomp) (GPL-3.0), [paraLLEl-GS](https://github.com/Arntzen-Software/parallel-gs)
(LGPL-3.0) with Granite (MIT), raylib, Dear ImGui, FFmpeg. This project is GPL-3.0, see `LICENSE`.

Not affiliated with Nickelodeon, THQ or Sony.
