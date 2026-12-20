; Installatieprogramma. Bouwen: npm.cmd run installer
#ifndef Versie
  #error Bouw dit via "npm.cmd run installer"
#endif

[Setup]
; Nooit wijzigen: hieraan herkent Windows een update.
AppId={{6E1B8C52-3B7A-4D0E-9C54-7A1F2D9E6B33}
AppName=Windowwasher
AppVersion={#Versie}
AppVerName=Windowwasher {#Versie}
AppPublisher=Windowwasher
VersionInfoVersion={#Versie}
DefaultDirName={autopf}\Windowwasher
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableReadyPage=yes
; Beheerder is nodig voor de programmamap en de firewallregel.
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
; Draait het spel nog, dan vraagt de installer om het eerst af te sluiten.
AppMutex=Windowwasher-3000
SetupIconFile=inhoud\Windowwasher.ico
UninstallDisplayIcon={app}\Windowwasher.exe
UninstallDisplayName=Windowwasher
OutputBaseFilename=Windowwasher-installer
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "nl"; MessagesFile: "compiler:Languages\Dutch.isl"

[Tasks]
Name: "bureaublad"; Description: "Icoon op het bureaublad"
Name: "firewall"; Description: "Vrienden van buitenaf toelaten in Windows Firewall (poort 3000)"

[InstallDelete]
; Geen oude bestanden laten liggen bij een update.
Type: filesandordirs; Name: "{app}\server"
Type: filesandordirs; Name: "{app}\shared"
Type: filesandordirs; Name: "{app}\dist"
Type: filesandordirs; Name: "{app}\node_modules"

[Files]
Source: "inhoud\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\Windowwasher"; Filename: "{app}\Windowwasher.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Windowwasher"; Filename: "{app}\Windowwasher.exe"; WorkingDir: "{app}"; Tasks: bureaublad

[Run]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Windowwasher server"""; Flags: runhidden; StatusMsg: "Firewall instellen..."
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Windowwasher server"" dir=in action=allow program=""{app}\node\node.exe"" protocol=TCP localport=3000"; Flags: runhidden; Tasks: firewall; StatusMsg: "Firewall instellen..."
Filename: "{app}\Windowwasher.exe"; Description: "Windowwasher starten"; Flags: postinstall nowait skipifsilent runasoriginaluser

[UninstallRun]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Windowwasher server"""; Flags: runhidden; RunOnceId: "firewall"
