# Reads "now playing" info from Windows (GSMTC) and prints one JSON line per change.
# Accepts commands on stdin: toggle | next | prev
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, [Type]$type) {
    $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
    $null = $task.Wait(3000)
    $task.Result
}
function Out-Line($obj) {
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
}

$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $reader.ReadLineAsync()
$lastKey = $null
$lastOut = $null
$tick = 0

while ($true) {
    if ($pending.IsCompleted) {
        $cmd = $pending.Result
        if ($null -eq $cmd) { break }   # parent closed stdin
        $s = $mgr.GetCurrentSession()
        if ($s) {
            switch ($cmd.Trim()) {
                'toggle' { $null = $s.TryTogglePlayPauseAsync() }
                'next'   { $null = $s.TrySkipNextAsync() }
                'prev'   { $null = $s.TrySkipPreviousAsync() }
            }
        }
        $pending = $reader.ReadLineAsync()
        $tick = 2
    }

    if ($tick -le 0) {
        $tick = 5
        $s = $mgr.GetCurrentSession()
        $art = $null
        if ($s) {
            $p  = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
            $playing = $s.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing'
            $tl = $s.GetTimelineProperties()
            $pos = $tl.Position.TotalSeconds
            if ($playing -and $tl.LastUpdatedTime.Year -gt 2000) {
                $pos += ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds
            }
            $key = "$($p.Title)|$($p.Artist)"
            if ($key -ne $lastKey) {
                $lastKey = $key
                $art = ''
                if ($p.Thumbnail) {
                    try {
                        $rs = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
                        $ns = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($rs)
                        $ms = New-Object System.IO.MemoryStream
                        $ns.CopyTo($ms)
                        $art = [Convert]::ToBase64String($ms.ToArray())
                    } catch {}
                }
            }
            $info = [ordered]@{
                type    = 'media'
                title   = $p.Title
                artist  = $p.Artist
                app     = $s.SourceAppUserModelId
                playing = $playing
                pos     = [math]::Round($pos, 1)
                dur     = [math]::Round($tl.EndTime.TotalSeconds, 1)
            }
        } else {
            if ($null -ne $lastKey) { $art = '' }
            $lastKey = $null
            $info = [ordered]@{ type = 'media'; title = $null }
        }
        $json = $info | ConvertTo-Json -Compress
        if ($json -ne $lastOut) { $lastOut = $json; Out-Line $info }
        if ($null -ne $art) { Out-Line ([ordered]@{ type = 'art'; data = $art }) }
    }

    Start-Sleep -Milliseconds 200
    $tick--
}
