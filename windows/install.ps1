# Right Click Kiosk - installer.  Run in PowerShell as Administrator:
#   irm https://<your-site>/install.ps1 | iex
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Say($t, $c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Step($t) { Write-Host ''; Write-Host ">> $t" -ForegroundColor Yellow }

$me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Say 'Please open PowerShell as Administrator (right-click > Run as administrator) and run this again.' Red; return }

$Server = '__SERVER__'
if ($Server -like '__*') { $Server = Read-Host 'Server address (example: https://right-click-kiosk.example.workers.dev)' }
$Server = $Server.TrimEnd('/')
$App = Join-Path $env:ProgramFiles 'RightClickKiosk'
$Data = Join-Path $env:ProgramData 'RightClickKiosk'
$KioskUser = 'Kiosk'

Say ''
Say '  Right Click Kiosk - installer' White
Say '  ------------------------------'
$Key = (Read-Host 'Computer key (from the admin: Computers > Settings)').Trim()
Step 'Checking the key with the server'
try { $cfg = Invoke-RestMethod -Method Post -Uri "$Server/api/kiosk/config" -Headers @{ 'x-device-key' = $Key } -ContentType 'application/json' -Body '{}' }
catch { Say 'The key is not correct, or there is no internet. Nothing was changed.' Red; return }
Say ("This computer is: " + $cfg.kiosk.name) Green

do {
  $c1 = Read-Host 'Choose an emergency code (4-10 digits) to unlock this computer without internet' -AsSecureString
  $c2 = Read-Host 'Type the code again' -AsSecureString
  $p1 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($c1))
  $p2 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($c2))
  $okCode = ($p1 -eq $p2) -and ($p1 -match '^\d{4,10}$')
  if (-not $okCode) { Say 'The codes are not the same, or not 4-10 digits. Try again.' Red }
} until ($okCode)

function Hash-Pw($pw) {
  $b = New-Object byte[] 8; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  $salt = ($b | ForEach-Object { $_.ToString('x2') }) -join ''
  $k = New-Object Security.Cryptography.Rfc2898DeriveBytes(([Text.Encoding]::UTF8.GetBytes($pw)), ([Text.Encoding]::UTF8.GetBytes($salt)), 10000, [Security.Cryptography.HashAlgorithmName]::SHA256)
  return $salt + ':' + [Convert]::ToBase64String($k.GetBytes(32))
}

Step 'Stopping an older version (if there is one)'
if (Get-Service RightClickKiosk -ErrorAction SilentlyContinue) { Stop-Service RightClickKiosk -Force -ErrorAction SilentlyContinue; Start-Sleep 2 }
Get-Process RightClickAgent -ErrorAction SilentlyContinue | Stop-Process -Force

Step 'Folders'
foreach ($d in @($App, "$App\src", "$App\lib", $Data, "$Data\shared", "$Data\logs")) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
icacls "$Data\shared" /grant '*S-1-5-32-545:(OI)(CI)M' /T /Q | Out-Null      # Users may write (session state, offline usage)
icacls "$Data\logs" /grant '*S-1-5-32-545:(OI)(CI)M' /T /Q | Out-Null

Step 'Downloading the program from the server'
$appFiles = Invoke-RestMethod -Method Post -Uri "$Server/api/kiosk/app" -Headers @{ 'x-device-key' = $Key } -ContentType 'application/json' -Body '{}'
$utf8 = New-Object Text.UTF8Encoding($false)
foreach ($p in $appFiles.files.PSObject.Properties) {
  $target = if ($p.Name -in @('build.cmd', 'uninstall.ps1', 'lock.html')) { Join-Path $App $p.Name } else { Join-Path "$App\src" $p.Name }
  [IO.File]::WriteAllText($target, $p.Value, $utf8)
  if ($p.Name -eq 'lock.html') { [IO.File]::WriteAllText((Join-Path "$App\src" $p.Name), $p.Value, $utf8) }
}
Set-Content -Path "$App\version.txt" -Value $appFiles.version -Encoding ASCII
Say ("Program version " + $appFiles.version) Green

Step 'Downloading the web view (Microsoft WebView2)'
$wvVer = '1.0.2903.40'
$tmp = Join-Path $env:TEMP 'rck-wv2'; Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory $tmp | Out-Null
Invoke-WebRequest "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/$wvVer" -OutFile "$tmp\wv.zip" -UseBasicParsing
Expand-Archive "$tmp\wv.zip" "$tmp\x" -Force
Copy-Item "$tmp\x\lib\net462\Microsoft.Web.WebView2.Core.dll", "$tmp\x\lib\net462\Microsoft.Web.WebView2.WinForms.dll" "$App\lib\" -Force
$arch = if ([Environment]::Is64BitOperatingSystem) { 'win-x64' } else { 'win-x86' }
Copy-Item "$tmp\x\runtimes\$arch\native\WebView2Loader.dll" "$App\lib\" -Force
$rt = Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -ErrorAction SilentlyContinue
if (-not $rt -or -not $rt.pv -or $rt.pv -eq '0.0.0.0') {
  Say 'Installing the WebView2 runtime...'
  Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile "$tmp\wv2setup.exe" -UseBasicParsing
  Start-Process "$tmp\wv2setup.exe" -ArgumentList '/silent /install' -Wait
}

Step 'Building the program on this computer'
$build = & cmd.exe /c "`"$App\build.cmd`" `"$App\src`" `"$App`"" 2>&1
if (-not (Test-Path "$App\RightClickService.exe") -or -not (Test-Path "$App\RightClickAgent.exe")) { Say ($build | Out-String) Red; Say 'Build failed. Nothing else was changed. Please send the text above.' Red; return }
Say 'Built' Green

Step 'Settings file'
$conf = @{ server = $Server; device_key = $Key; kiosk_user = $KioskUser; emergency_hash = (Hash-Pw $p1) } | ConvertTo-Json
[IO.File]::WriteAllText("$Data\config.json", $conf, $utf8)
icacls "$Data\config.json" /inheritance:r /grant:r '*S-1-5-18:F' '*S-1-5-32-544:F' '*S-1-5-32-545:R' /Q | Out-Null

Step "Windows user '$KioskUser' for customers (logs in by itself)"
Add-Type -AssemblyName System.Web
$kpw = [System.Web.Security.Membership]::GeneratePassword(20, 4)
$sec = ConvertTo-SecureString $kpw -AsPlainText -Force
if (Get-LocalUser -Name $KioskUser -ErrorAction SilentlyContinue) { Set-LocalUser -Name $KioskUser -Password $sec -PasswordNeverExpires $true }
else { New-LocalUser -Name $KioskUser -Password $sec -FullName 'Right Click Kiosk' -Description 'Customer computer user' -PasswordNeverExpires -UserMayNotChangePassword | Out-Null }
try { Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $KioskUser -ErrorAction Stop } catch {}
try { Remove-LocalGroupMember -SID 'S-1-5-32-544' -Member $KioskUser -ErrorAction Stop } catch {}
$wl = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
Set-ItemProperty $wl AutoAdminLogon '1'; Set-ItemProperty $wl DefaultUserName $KioskUser; Set-ItemProperty $wl DefaultPassword $kpw
Set-ItemProperty $wl DefaultDomainName $env:COMPUTERNAME; Set-ItemProperty $wl ForceAutoLogon '1'; Set-ItemProperty $wl DisableCAD 1 -Type DWord
Remove-ItemProperty $wl AutoLogonCount -ErrorAction SilentlyContinue

Step 'Computer settings: no user switching, no lock screen, never sleep'
$sys = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
Set-ItemProperty $sys HideFastUserSwitching 1 -Type DWord
New-Item 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization' -Force | Out-Null
Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization' NoLockScreen 1 -Type DWord
powercfg /change standby-timeout-ac 0 | Out-Null; powercfg /change hibernate-timeout-ac 0 | Out-Null

Step 'Windows Update: never restart during the day, our program installs updates at night'
$wu = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate'; $au = "$wu\AU"
New-Item $au -Force | Out-Null
Set-ItemProperty $au NoAutoRebootWithLoggedOnUsers 1 -Type DWord
Set-ItemProperty $au AUOptions 3 -Type DWord        # download automatically, install when our program says (at night)
Set-ItemProperty $wu SetActiveHours 1 -Type DWord; Set-ItemProperty $wu ActiveHoursStart 5 -Type DWord; Set-ItemProperty $wu ActiveHoursEnd 23 -Type DWord

Step 'Antivirus: do not block the program'
try { Add-MpPreference -ExclusionPath $App } catch { Say 'Could not add the antivirus exclusion (not a problem).' }

Step 'Service (starts with Windows, restarts by itself)'
if (Get-Service RightClickKiosk -ErrorAction SilentlyContinue) { sc.exe delete RightClickKiosk | Out-Null; Start-Sleep 2 }
sc.exe create RightClickKiosk binPath= "`"$App\RightClickService.exe`"" start= auto DisplayName= "Right Click Kiosk" | Out-Null
sc.exe description RightClickKiosk "Right Click Kiosk - customer computer control" | Out-Null
sc.exe failure RightClickKiosk reset= 60 actions= restart/2000/restart/2000/restart/2000 | Out-Null
sc.exe sdset RightClickKiosk 'D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)' | Out-Null   # only admins can stop it
Start-Service RightClickKiosk

Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
Say ''
Say 'Done. The computer will restart in 15 seconds and open the kiosk screen.' Green
Say 'Emergency on the lock screen: Ctrl + Shift + Alt + A, then your code.' White
Start-Sleep 15
Restart-Computer -Force
