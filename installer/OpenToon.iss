; The installer, made by .github/workflows/windows.yml from the files of the portable version.
; It installs for the current user, so that the launcher can update itself without administrator rights.
[Setup]
AppId={{7C0B3E5A-52C4-4C0E-9C1B-0A6F3D9E21B7}
AppName=OpenToon
AppVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\OpenToon
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
LicenseFile={#Files}\LICENSE
OutputBaseFilename=OpenToon-{#AppVersion}-setup
UninstallDisplayIcon={app}\OpenToon.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Tasks]
Name: desktopicon; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[Files]
Source: "{#Files}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{userprograms}\OpenToon"; Filename: "{app}\OpenToon.exe"
Name: "{userdesktop}\OpenToon"; Filename: "{app}\OpenToon.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\OpenToon.exe"; Description: "{cm:LaunchProgram,OpenToon}"; Flags: nowait postinstall skipifsilent

; What the updater and the setup of a game put here. The games, with the player's saves, are in the OpenToon folder of the user profile and stay.
[UninstallDelete]
Type: filesandordirs; Name: "{app}\.update"
Type: filesandordirs; Name: "{app}\games"
Type: filesandordirs; Name: "{app}\launcher"
Type: filesandordirs; Name: "{app}\patches"
Type: filesandordirs; Name: "{app}\tools"
Type: filesandordirs; Name: "{app}\PS2Recomp"
Type: filesandordirs; Name: "{app}\parallel-gs"
Type: files; Name: "{app}\*.version"
