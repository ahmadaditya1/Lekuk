# Lekuk system bridge. Prints one JSON object per line; reads commands from stdin.
#   media + sessions + cover art  (Windows media session API)
#   volume, audio devices, fullscreen state  (Core Audio / shell32 via C#)
#   clipboard history = the Win+V list  (Windows clipboard API)
# Commands: toggle | next | prev | src <appId|auto> | vol <0-100> | mute <0|1>
#           devices | default <deviceId> | clip | clipuse <index>
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -Language CSharp -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Lekuk {
  public enum EDataFlow { Render = 0, Capture = 1 }
  public enum ERole { Console = 0, Multimedia = 1, Communications = 2 }

  [StructLayout(LayoutKind.Sequential)]
  public struct PROPERTYKEY { public Guid fmtid; public int pid; }

  [StructLayout(LayoutKind.Explicit, Size = 24)]
  public struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }

  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(EDataFlow flow, int stateMask, out IMMDeviceCollection devices);
    int GetDefaultAudioEndpoint(EDataFlow flow, ERole role, out IMMDevice device);
  }

  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IMMDeviceCollection {
    int GetCount(out int count);
    int Item(int index, out IMMDevice device);
  }

  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    int OpenPropertyStore(int access, out IPropertyStore store);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  }

  [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPropertyStore {
    int GetCount(out int count);
    int GetAt(int i, out PROPERTYKEY key);
    int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
  }

  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr n);
    int UnregisterControlChangeNotify(IntPtr n);
    int GetChannelCount(out uint c);
    int SetMasterVolumeLevel(float db, ref Guid ctx);
    int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
    int GetMasterVolumeLevel(out float db);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(uint ch, float db, ref Guid ctx);
    int SetChannelVolumeLevelScalar(uint ch, float level, ref Guid ctx);
    int GetChannelVolumeLevel(uint ch, out float db);
    int GetChannelVolumeLevelScalar(uint ch, out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }

  // Undocumented but long-stable interface Windows' own sound settings use to change the default device.
  [ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPolicyConfig {
    int GetMixFormat(); int GetDeviceFormat(); int ResetDeviceFormat(); int SetDeviceFormat();
    int GetProcessingPeriod(); int SetProcessingPeriod(); int GetShareMode(); int SetShareMode();
    int GetPropertyValue(); int SetPropertyValue();
    int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, ERole role);
  }

  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] public class MMDeviceEnumeratorCom {}
  [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] public class PolicyConfigCom {}

  public static class Sys {
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PROPVARIANT pv);
    [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);

    static IMMDeviceEnumerator En() { return (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom()); }

    static string Q(string s) {
      if (s == null) return "null";
      var b = new StringBuilder("\"");
      foreach (char c in s) {
        if (c == '"' || c == '\\') { b.Append('\\').Append(c); }
        else if (c < ' ') { b.AppendFormat("\\u{0:x4}", (int)c); }
        else b.Append(c);
      }
      return b.Append('"').ToString();
    }

    static string Name(IMMDevice d) {
      IPropertyStore s;
      if (d.OpenPropertyStore(0, out s) != 0 || s == null) return "?";
      var k = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
      PROPVARIANT v;
      if (s.GetValue(ref k, out v) != 0) return "?";
      string name = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : "?";
      PropVariantClear(ref v);
      return name;
    }

    static string DefaultId(EDataFlow flow) {
      IMMDevice d;
      if (En().GetDefaultAudioEndpoint(flow, ERole.Multimedia, out d) != 0 || d == null) return "";
      string id; d.GetId(out id);
      return id;
    }

    static string List(EDataFlow flow) {
      IMMDeviceCollection col;
      var b = new StringBuilder("[");
      if (En().EnumAudioEndpoints(flow, 1, out col) != 0 || col == null) return "[]";
      int n; col.GetCount(out n);
      string def = DefaultId(flow);
      for (int i = 0; i < n; i++) {
        IMMDevice d; col.Item(i, out d);
        string id; d.GetId(out id);
        if (i > 0) b.Append(',');
        b.Append("{\"id\":").Append(Q(id)).Append(",\"name\":").Append(Q(Name(d)))
         .Append(",\"default\":").Append(id == def ? "true" : "false").Append('}');
      }
      return b.Append(']').ToString();
    }

    public static string DevicesJson() {
      return "{\"type\":\"devices\",\"output\":" + List(EDataFlow.Render) + ",\"input\":" + List(EDataFlow.Capture) + "}";
    }

    public static void SetDefault(string id) {
      var pc = (IPolicyConfig)(new PolicyConfigCom());
      pc.SetDefaultEndpoint(id, ERole.Console);
      pc.SetDefaultEndpoint(id, ERole.Multimedia);
      pc.SetDefaultEndpoint(id, ERole.Communications);
    }

    static IAudioEndpointVolume Vol() {
      IMMDevice d;
      if (En().GetDefaultAudioEndpoint(EDataFlow.Render, ERole.Multimedia, out d) != 0 || d == null) return null;
      Guid iid = typeof(IAudioEndpointVolume).GUID;
      object o;
      if (d.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) return null;
      return (IAudioEndpointVolume)o;
    }

    // "level,muted" e.g. "42,0"; empty when there is no output device
    public static string VolumeState() {
      var v = Vol();
      if (v == null) return "";
      float l; bool m;
      v.GetMasterVolumeLevelScalar(out l);
      v.GetMute(out m);
      return Math.Round(l * 100) + "," + (m ? 1 : 0);
    }

    public static void SetVolume(int pct) {
      var v = Vol(); if (v == null) return;
      Guid g = Guid.Empty;
      v.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, pct)) / 100f, ref g);
    }

    public static void SetMute(bool m) {
      var v = Vol(); if (v == null) return;
      Guid g = Guid.Empty;
      v.SetMute(m, ref g);
    }

    // true while a full-screen app (game, video, presentation) is in front
    public static bool FullScreen() {
      int s;
      if (SHQueryUserNotificationState(out s) != 0) return false;
      return s == 2 || s == 3 || s == 4;
    }
  }

  // Name and icon of the app behind a media session, looked up in the Start menu's
  // app list (shell:AppsFolder) by its AppUserModelID. Works for desktop apps,
  // Store apps and browsers alike.
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IShellItem {
    int BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    int GetParent(out IShellItem parent);
    int GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct SIZE { public int cx; public int cy; }

  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IShellItemImageFactory {
    int GetImage(SIZE size, int flags, out IntPtr hbm);
  }

  public static class AppInfo {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItem item);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

    static IShellItem Item(string aumid) {
      Guid iid = typeof(IShellItem).GUID;
      IShellItem it;
      if (SHCreateItemFromParsingName("shell:AppsFolder\\" + aumid, IntPtr.Zero, ref iid, out it) != 0) return null;
      return it;
    }

    public static string Name(string aumid) {
      try {
        var it = Item(aumid);
        if (it == null) return null;
        string n;
        it.GetDisplayName(0, out n);
        return n;
      } catch { return null; }
    }

    // base64 PNG with transparency, or null
    public static string IconPng(string aumid, int size) {
      IntPtr h = IntPtr.Zero;
      try {
        var it = Item(aumid);
        if (it == null) return null;
        var f = (IShellItemImageFactory)it;
        // BIGGERSIZEOK | ICONONLY
        if (f.GetImage(new SIZE { cx = size, cy = size }, 0x1 | 0x4, out h) != 0) return null;
        using (var src = Image.FromHbitmap(h)) {
          var rect = new Rectangle(0, 0, src.Width, src.Height);
          var data = src.LockBits(rect, ImageLockMode.ReadOnly, src.PixelFormat);
          try {
            // FromHbitmap drops alpha; read the same pixels back as ARGB to keep it
            using (var view = new Bitmap(data.Width, data.Height, data.Stride, PixelFormat.Format32bppArgb, data.Scan0))
            using (var copy = new Bitmap(view))
            using (var ms = new MemoryStream()) {
              copy.Save(ms, ImageFormat.Png);
              return Convert.ToBase64String(ms.ToArray());
            }
          } finally { src.UnlockBits(data); }
        }
      } catch { return null; }
      finally { if (h != IntPtr.Zero) DeleteObject(h); }
    }
  }
}
'@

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
function Out-Json($obj) {
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 5))
    [Console]::Out.Flush()
}
function Out-Raw([string]$s) {
    [Console]::Out.WriteLine($s)
    [Console]::Out.Flush()
}

$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.ApplicationModel.DataTransfer.Clipboard, Windows.ApplicationModel.DataTransfer, ContentType = WindowsRuntime]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]

$source = 'auto'
$clipItems = @()
$appNames = @{}
$lastIconApp = $null

function Get-AppName([string]$id) {
    if (-not $id) { return $null }
    if (-not $appNames.ContainsKey($id)) { $appNames[$id] = [Lekuk.AppInfo]::Name($id) }
    $appNames[$id]
}

function Get-Session {
    if ($source -ne 'auto') {
        foreach ($s in $mgr.GetSessions()) { if ($s.SourceAppUserModelId -eq $source) { return $s } }
    }
    # auto: whatever is playing wins over a paused "current" session
    foreach ($s in $mgr.GetSessions()) {
        if ($s.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing') { return $s }
    }
    $mgr.GetCurrentSession()
}

function Send-Clip {
    $script:clipItems = @()
    $list = @()
    $enabled = [Windows.ApplicationModel.DataTransfer.Clipboard]::IsHistoryEnabled()
    if ($enabled) {
        $r = Await ([Windows.ApplicationModel.DataTransfer.Clipboard]::GetHistoryItemsAsync()) ([Windows.ApplicationModel.DataTransfer.ClipboardHistoryItemsResult])
        $i = 0
        foreach ($item in $r.Items) {
            if ($i -ge 25) { break }
            $formats = @($item.Content.AvailableFormats)
            $kind = 'other'; $text = ''
            if ($formats -contains 'Text') {
                $kind = 'text'
                $text = Await ($item.Content.GetTextAsync()) ([string])
                if ($text.Length -gt 400) { $text = $text.Substring(0, 400) }
            } elseif ($formats -contains 'Bitmap') { $kind = 'image' }
            elseif ($formats -contains 'StorageItems') { $kind = 'files' }
            $script:clipItems += $item
            $list += [ordered]@{ i = $i; kind = $kind; text = $text; time = $item.Timestamp.ToUnixTimeMilliseconds() }
            $i++
        }
    }
    Out-Json ([ordered]@{ type = 'clip'; enabled = $enabled; items = @($list) })
}

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $reader.ReadLineAsync()
$lastKey = $null; $lastMedia = $null; $lastVol = $null; $lastDev = $null; $lastFs = $null
$tick = 0; $devTick = 0

while ($true) {
    while ($pending.IsCompleted) {
        $line = $pending.Result
        if ($null -eq $line) { exit }   # parent closed stdin
        $pending = $reader.ReadLineAsync()
        $cmd, $arg = $line.Trim() -split ' ', 2
        switch ($cmd) {
            'toggle'  { $s = Get-Session; if ($s) { $null = $s.TryTogglePlayPauseAsync() }; $tick = 2 }
            'next'    { $s = Get-Session; if ($s) { $null = $s.TrySkipNextAsync() }; $tick = 2 }
            'prev'    { $s = Get-Session; if ($s) { $null = $s.TrySkipPreviousAsync() }; $tick = 2 }
            'src'     { $source = if ($arg) { $arg } else { 'auto' }; $lastKey = $null; $tick = 0 }
            'vol'     { [Lekuk.Sys]::SetVolume([int]$arg) }
            'mute'    { [Lekuk.Sys]::SetMute($arg -eq '1') }
            'devices' { $lastDev = $null; $devTick = 0 }
            'default' { [Lekuk.Sys]::SetDefault($arg); $lastDev = $null; $devTick = 2 }
            'clip'    { Send-Clip }
            'clipuse' {
                $n = [int]$arg
                if ($n -ge 0 -and $n -lt $clipItems.Count) {
                    $null = [Windows.ApplicationModel.DataTransfer.Clipboard]::SetHistoryItemAsContent($clipItems[$n])
                    Out-Json ([ordered]@{ type = 'clipused'; i = $n })
                }
            }
        }
    }

    # volume + fullscreen: every tick (cheap)
    $vol = [Lekuk.Sys]::VolumeState()
    if ($vol -ne $lastVol) {
        $lastVol = $vol
        if ($vol) {
            $p = $vol -split ','
            Out-Raw ('{"type":"volume","level":' + $p[0] + ',"muted":' + ($(if ($p[1] -eq '1') { 'true' } else { 'false' })) + '}')
        }
    }
    $fs = [Lekuk.Sys]::FullScreen()
    if ($fs -ne $lastFs) { $lastFs = $fs; Out-Json ([ordered]@{ type = 'fullscreen'; on = $fs }) }

    # audio devices: every ~3s, only when changed
    if ($devTick -le 0) {
        $devTick = 15
        $dev = [Lekuk.Sys]::DevicesJson()
        if ($dev -ne $lastDev) { $lastDev = $dev; Out-Raw $dev }
    }
    $devTick--

    # media: every ~1s
    if ($tick -le 0) {
        $tick = 5
        $s = Get-Session
        $art = $null
        $sessions = @()
        foreach ($x in $mgr.GetSessions()) {
            $xp = Await ($x.TryGetMediaPropertiesAsync()) $propsType
            $sessions += [ordered]@{
                app     = $x.SourceAppUserModelId
                name    = Get-AppName $x.SourceAppUserModelId
                title   = $xp.Title
                playing = $x.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing'
            }
        }
        if ($s) {
            $p  = Await ($s.TryGetMediaPropertiesAsync()) $propsType
            $playing = $s.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing'
            $tl = $s.GetTimelineProperties()
            $pos = $tl.Position.TotalSeconds
            if ($playing -and $tl.LastUpdatedTime.Year -gt 2000) {
                $pos += ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds
            }
            $key = "$($s.SourceAppUserModelId)|$($p.Title)|$($p.Artist)"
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
                type     = 'media'
                title    = $p.Title
                artist   = $p.Artist
                album    = $p.AlbumTitle
                app      = $s.SourceAppUserModelId
                appName  = Get-AppName $s.SourceAppUserModelId
                playing  = $playing
                pos      = [math]::Round($pos, 1)
                dur      = [math]::Round($tl.EndTime.TotalSeconds, 1)
                source   = $source
                sessions = @($sessions)
            }
        } else {
            if ($null -ne $lastKey) { $art = '' }
            $lastKey = $null
            $info = [ordered]@{ type = 'media'; title = $null; source = $source; sessions = @($sessions) }
        }
        $json = $info | ConvertTo-Json -Compress -Depth 5
        if ($json -ne $lastMedia) { $lastMedia = $json; Out-Raw $json }
        if ($null -ne $art) { Out-Json ([ordered]@{ type = 'art'; data = $art }) }
        # the source app's icon, sent once per app change (used when there is no cover)
        $appId = if ($s) { $s.SourceAppUserModelId } else { $null }
        if ($appId -ne $lastIconApp) {
            $lastIconApp = $appId
            $icon = if ($appId) { [Lekuk.AppInfo]::IconPng($appId, 96) } else { $null }
            Out-Json ([ordered]@{ type = 'appicon'; app = $appId; data = $icon })
        }
    }
    $tick--

    Start-Sleep -Milliseconds 200
}
