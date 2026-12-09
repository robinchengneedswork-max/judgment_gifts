# hotspot.ps1 — turn this laptop's Mobile Hotspot on (or off) for the phone remote, even with NO
# internet. The Settings toggle refuses without an internet connection ("can't set up mobile
# hotspot"), but the same WinRT tethering API will start from any saved network profile; the phones
# then talk to the laptop at 192.168.137.1 and nothing needs the internet.
#   hotspot.bat        start it, print the network name + password
#   hotspot.bat off    stop it

param([string]$Mode = 'on')
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-WinRt($op, [type]$resultType) {
  $task = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($op))
  $null = $task.Wait(30000)
  $task.Result
}

$NI = [Windows.Networking.Connectivity.NetworkInformation]
$TM = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]
$Result = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]

# The internet profile if there is one, then every other saved profile: any of them can host it.
$profiles = @()
$inet = $NI::GetInternetConnectionProfile()
if ($inet) { $profiles += $inet }
$profiles += @($NI::GetConnectionProfiles() | Where-Object { -not $inet -or $_.ProfileName -ne $inet.ProfileName })

if ($Mode -eq 'off') {
  foreach ($p in $profiles) {
    try {
      $m = $TM::CreateFromConnectionProfile($p)
      if ($m.TetheringOperationalState -eq 'On') { $r = Wait-WinRt ($m.StopTetheringAsync()) $Result; Write-Host "Hotspot off ($($r.Status))."; exit 0 }
    } catch {}
  }
  Write-Host 'Hotspot was not on.'; exit 0
}

foreach ($p in $profiles) {
  try {
    if ($TM::GetTetheringCapabilityFromConnectionProfile($p) -ne 'Enabled') { continue }
    $m = $TM::CreateFromConnectionProfile($p)
    if ($m.TetheringOperationalState -ne 'On') {
      $r = Wait-WinRt ($m.StartTetheringAsync()) $Result
      if ($r.Status -eq 'WiFiDeviceOff') {
        # Same answer from every profile: the Wi-Fi driver isn't offering Wi-Fi Direct (netsh wlan show
        # drivers -> "Wireless Display ... Wi-Fi Driver: No"), which the hotspot is built on.
        Write-Host ''
        Write-Host '  Windows says the Wi-Fi card cannot host a hotspot right now (WiFiDeviceOff).' -ForegroundColor Red
        Write-Host '  This laptop''s Wi-Fi driver is not offering Wi-Fi Direct, which Mobile Hotspot needs.'
        Write-Host '  Plan B: turn on a PHONE hotspot, join it with this laptop AND the remote phone,'
        Write-Host '  then press Q on the projector. No internet is needed for any of it.'
        exit 1
      }
      if ($r.Status -ne 'Success') { Write-Host "  (via '$($p.ProfileName)': $($r.Status) $($r.AdditionalErrorMessage))"; continue }
    }
    $cfg = $m.GetCurrentAccessPointConfiguration()
    Write-Host ''
    Write-Host '  HOTSPOT ON' -ForegroundColor Red
    Write-Host "  Network:  $($cfg.Ssid)"
    Write-Host "  Password: $($cfg.Passphrase)"
    Write-Host ''
    Write-Host '  Join it on your phone (say "stay connected" if it warns there is no internet),'
    Write-Host '  then press Q on the projector until the QR says "this laptop''s hotspot".'
    Write-Host '  Turn it off afterwards with:  hotspot.bat off'
    exit 0
  } catch { Write-Host "  (via '$($p.ProfileName)': $($_.Exception.Message))" }
}
Write-Host 'Could not start the hotspot. Use a phone hotspot instead (see judgment-day/CLAUDE.md).' -ForegroundColor Red
exit 1
