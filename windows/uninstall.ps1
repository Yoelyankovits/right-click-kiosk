# Right Click Kiosk - removes the system from this computer (started by the service, or by an administrator)
param([switch]$Quiet)
$ErrorActionPreference = 'SilentlyContinue'
$App = Join-Path $env:ProgramFiles 'RightClickKiosk'
$Data = Join-Path $env:ProgramData 'RightClickKiosk'
$KioskUser = 'Kiosk'
try { $conf = Get-Content "$Data\config.json" -Raw | ConvertFrom-Json; if ($conf.kiosk_user) { $KioskUser = $conf.kiosk_user } } catch {}

# the service and the screen
sc.exe config RightClickKiosk start= disabled | Out-Null
Get-Process RightClickAgent | Stop-Process -Force
Stop-Service RightClickKiosk -Force
sc.exe delete RightClickKiosk | Out-Null

# no more automatic login
$wl = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
Set-ItemProperty $wl AutoAdminLogon '0'; Remove-ItemProperty $wl DefaultPassword; Remove-ItemProperty $wl ForceAutoLogon

# the kiosk user's limits (if the user is loaded)
try {
  $sid = (New-Object Security.Principal.NTAccount($env:COMPUTERNAME, $KioskUser)).Translate([Security.Principal.SecurityIdentifier]).Value
  $hku = "Registry::HKEY_USERS\$sid"
  if (Test-Path $hku) {
    Remove-ItemProperty "$hku\Software\Microsoft\Windows\CurrentVersion\Policies\System" DisableTaskMgr, DisableLockWorkstation, DisableChangePassword, DisableRegistryTools
    Remove-ItemProperty "$hku\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer" DisallowRun
    Remove-Item "$hku\Software\Microsoft\Windows\CurrentVersion\Policies\Explorer\DisallowRun" -Recurse
    Remove-ItemProperty "$hku\Software\Policies\Microsoft\Windows\System" DisableCMD
  }
} catch {}

# computer settings we changed
Remove-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' HideFastUserSwitching
Remove-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization' NoLockScreen
Remove-Item 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' -Recurse
try { Remove-MpPreference -ExclusionPath $App } catch {}

# printers: make sure none stays paused
Get-Printer | ForEach-Object { try { (Get-CimInstance Win32_Printer -Filter "Name='$($_.Name -replace "'", "''")'") | Invoke-CimMethod -MethodName Resume | Out-Null } catch {} }

# files
Remove-Item $Data -Recurse -Force
Start-Process cmd.exe -ArgumentList "/c ping -n 5 127.0.0.1 >nul & rd /s /q `"$App`"" -WindowStyle Hidden

if (-not $Quiet) { Write-Host 'Right Click Kiosk was removed. The Windows user Kiosk was kept. Restarting...' -ForegroundColor Green }
shutdown /r /t 10 /f /c "Right Click Kiosk removed"
