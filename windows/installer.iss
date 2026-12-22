; Installer. To build: npm.cmd run installer
#ifndef AppVer
  #error Build this with "npm.cmd run installer"
#endif

[Setup]
; Never change this: it is how Windows recognises an update.
AppId={{6E1B8C52-3B7A-4D0E-9C54-7A1F2D9E6B33}
AppName=Windowwasher
AppVersion={#AppVer}
AppVerName=Windowwasher {#AppVer}
AppPublisher=Windowwasher
VersionInfoVersion={#AppVer}
DefaultDirName={autopf}\Windowwasher
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableReadyPage=yes
; Administrator rights are needed for the program folder and the firewall rule.
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
; If the game is still running, the installer asks to close it first.
AppMutex=Windowwasher-3000
SetupIconFile=content\Windowwasher.ico
UninstallDisplayIcon={app}\Windowwasher.exe
UninstallDisplayName=Windowwasher
OutputBaseFilename=Windowwasher-installer
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktop"; Description: "Desktop icon"
Name: "firewall"; Description: "Allow friends from outside through Windows Firewall (port 3000)"

[InstallDelete]
; Leave no old files behind when updating.
Type: filesandordirs; Name: "{app}\server"
Type: filesandordirs; Name: "{app}\shared"
Type: filesandordirs; Name: "{app}\dist"
Type: filesandordirs; Name: "{app}\node_modules"
Type: filesandordirs; Name: "{app}\licenties"

[Files]
Source: "content\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\Windowwasher"; Filename: "{app}\Windowwasher.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Windowwasher"; Filename: "{app}\Windowwasher.exe"; WorkingDir: "{app}"; Tasks: desktop

[Run]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Windowwasher server"""; Flags: runhidden; StatusMsg: "Setting up the firewall..."
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Windowwasher server"" dir=in action=allow program=""{app}\node\node.exe"" protocol=TCP localport=3000"; Flags: runhidden; Tasks: firewall; StatusMsg: "Setting up the firewall..."
Filename: "{app}\Windowwasher.exe"; Description: "Start Windowwasher"; Flags: postinstall nowait skipifsilent runasoriginaluser

[UninstallRun]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Windowwasher server"""; Flags: runhidden; RunOnceId: "firewall"
