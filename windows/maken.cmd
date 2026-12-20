@echo off
rem Maakt Windowwasher.exe (het icoontje bij de klok) opnieuw met de compiler die in Windows zit.
cd /d "%~dp0.."
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize /out:Windowwasher.exe /win32icon:Windowwasher.ico /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll windows\Windowwasher.cs
