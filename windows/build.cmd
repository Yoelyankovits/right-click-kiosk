@echo off
rem Right Click Kiosk - builds the program on this computer with the C# compiler that comes with Windows.
rem   build.cmd <source folder> <output folder>
setlocal
set "SRC=%~1"
set "OUT=%~2"
set "APP=%~dp0"
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
set "REFS=/r:System.dll /r:System.Core.dll /r:System.Web.Extensions.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Security.dll /r:Microsoft.CSharp.dll"
"%CSC%" /nologo /optimize /target:exe /out:"%OUT%\RightClickService.exe" %REFS% /r:System.ServiceProcess.dll "%SRC%\Common.cs" "%SRC%\Service.cs"
if errorlevel 1 exit /b 1
"%CSC%" /nologo /optimize /target:winexe /out:"%OUT%\RightClickAgent.exe" %REFS% /r:"%APP%lib\Microsoft.Web.WebView2.Core.dll" /r:"%APP%lib\Microsoft.Web.WebView2.WinForms.dll" "%SRC%\Common.cs" "%SRC%\Agent.cs"
if errorlevel 1 exit /b 1
copy /y "%APP%lib\*.dll" "%OUT%\" >nul
exit /b 0
