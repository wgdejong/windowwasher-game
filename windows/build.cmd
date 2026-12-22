@echo off
rem Rebuilds Windowwasher.exe (the tray icon) with the compiler included in Windows.
cd /d "%~dp0.."
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize /out:Windowwasher.exe /win32icon:Windowwasher.ico /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll windows\Windowwasher.cs
