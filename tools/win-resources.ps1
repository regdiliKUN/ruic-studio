# 灵偶工坊 RuiC Studio · 给 EXE 写入图标与版本信息（替代 rcedit，零第三方依赖）
# 只调用 Windows 自带的 kernel32 资源更新 API（BeginUpdateResource / UpdateResource / EndUpdateResource）。
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File tools\win-resources.ps1 -Exe x.exe -Ico x.ico -Version 2.0.0
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [string]$Ico,
  [string]$Version = '2.0.0',
  [string]$Description = '灵偶工坊 RuiC Studio',
  [string]$Product = '灵偶工坊 RuiC Studio',
  [string]$Company = 'RuiC Studio',
  [string]$Copyright = 'MIT License',
  [string]$OriginalName = 'RuiCStudio.exe'
)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class RuicRes {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern IntPtr BeginUpdateResource(string file, bool deleteExisting);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool UpdateResource(IntPtr h, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool EndUpdateResource(IntPtr h, bool discard);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
  [DllImport("kernel32.dll")] static extern bool FreeLibrary(IntPtr h);
  delegate bool EnumNameProc(IntPtr mod, IntPtr type, IntPtr name, IntPtr param);
  delegate bool EnumLangProc(IntPtr mod, IntPtr type, IntPtr name, ushort lang, IntPtr param);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool EnumResourceNames(IntPtr mod, IntPtr type, EnumNameProc cb, IntPtr param);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool EnumResourceLanguages(IntPtr mod, IntPtr type, IntPtr name, EnumLangProc cb, IntPtr param);

  const int RT_ICON = 3, RT_GROUP_ICON = 14, RT_VERSION = 16;

  // 只收集整数 ID 的资源（node.exe 的图标 / 版本资源均为整数 ID）
  static List<KeyValuePair<int, ushort>> List(string file, int type) {
    var result = new List<KeyValuePair<int, ushort>>();
    IntPtr mod = LoadLibraryEx(file, IntPtr.Zero, 0x2 /* LOAD_LIBRARY_AS_DATAFILE */);
    if (mod == IntPtr.Zero) throw new Exception("无法读取 EXE 资源，错误码 " + Marshal.GetLastWin32Error());
    try {
      EnumResourceNames(mod, (IntPtr)type, (m, t, n, p) => {
        if (((long)n >> 16) != 0) return true;
        int id = (int)(long)n;
        EnumResourceLanguages(m, t, n, (m2, t2, n2, lang, p2) => { result.Add(new KeyValuePair<int, ushort>(id, lang)); return true; }, IntPtr.Zero);
        return true;
      }, IntPtr.Zero);
    } finally { FreeLibrary(mod); }
    return result;
  }

  static void Put(IntPtr h, int type, int name, ushort lang, byte[] data) {
    if (!UpdateResource(h, (IntPtr)type, (IntPtr)name, lang, data, data == null ? 0u : (uint)data.Length))
      throw new Exception("UpdateResource 失败，错误码 " + Marshal.GetLastWin32Error());
  }

  /* ---------------- 版本信息（VS_VERSIONINFO）二进制构造 ---------------- */
  static void Pad(BinaryWriter w) { while (w.BaseStream.Position % 4 != 0) w.Write((byte)0); }
  static void Sz(BinaryWriter w, string s) { w.Write(Encoding.Unicode.GetBytes(s + "\0")); }
  static byte[] Block(string key, ushort type, byte[] value, ushort valueLen, List<byte[]> children) {
    var ms = new MemoryStream(); var w = new BinaryWriter(ms);
    w.Write((ushort)0); w.Write(valueLen); w.Write(type); Sz(w, key); Pad(w);
    if (value != null) { w.Write(value); Pad(w); }
    if (children != null) foreach (var c in children) { Pad(w); w.Write(c); }
    var b = ms.ToArray(); var len = BitConverter.GetBytes((ushort)b.Length); b[0] = len[0]; b[1] = len[1];
    return b;
  }
  static byte[] Str(string k, string v) {
    return Block(k, 1, Encoding.Unicode.GetBytes(v + "\0"), (ushort)(v.Length + 1), null);
  }
  static byte[] VersionInfo(int[] v, Dictionary<string, string> strings, ushort lang) {
    var fixedInfo = new MemoryStream(); var f = new BinaryWriter(fixedInfo);
    uint ms = (uint)((v[0] << 16) | v[1]), ls = (uint)((v[2] << 16) | v[3]);
    f.Write(0xFEEF04BDu); f.Write(0x00010000u); f.Write(ms); f.Write(ls); f.Write(ms); f.Write(ls);
    f.Write(0x3Fu); f.Write(0u); f.Write(0x40004u /* VOS_NT_WINDOWS32 */); f.Write(1u /* VFT_APP */); f.Write(0u); f.Write(0u); f.Write(0u);
    var strs = new List<byte[]>(); foreach (var kv in strings) strs.Add(Str(kv.Key, kv.Value));
    var table = Block(lang.ToString("x4") + "04b0", 1, null, 0, strs);
    var sfi = Block("StringFileInfo", 1, null, 0, new List<byte[]> { table });
    var trans = new byte[4]; BitConverter.GetBytes(lang).CopyTo(trans, 0); BitConverter.GetBytes((ushort)1200).CopyTo(trans, 2);
    var vfi = Block("VarFileInfo", 1, null, 0, new List<byte[]> { Block("Translation", 0, trans, 4, null) });
    return Block("VS_VERSION_INFO", 0, fixedInfo.ToArray(), 52, new List<byte[]> { sfi, vfi });
  }

  public static string Apply(string exe, string ico, string version, string[] kv) {
    var log = new StringBuilder();
    var icons = List(exe, RT_ICON); var groups = List(exe, RT_GROUP_ICON); var vers = List(exe, RT_VERSION);
    ushort lang = groups.Count > 0 ? groups[0].Value : (ushort)1033;
    ushort verLang = vers.Count > 0 ? vers[0].Value : (ushort)1033;
    int groupId = groups.Count > 0 ? groups[0].Key : 1;

    IntPtr h = BeginUpdateResource(exe, false);
    if (h == IntPtr.Zero) throw new Exception("BeginUpdateResource 失败，错误码 " + Marshal.GetLastWin32Error());
    bool ok = false;
    try {
      if (!string.IsNullOrEmpty(ico)) {
        foreach (var r in icons) Put(h, RT_ICON, r.Key, r.Value, null);
        foreach (var r in groups) Put(h, RT_GROUP_ICON, r.Key, r.Value, null);
        byte[] f = File.ReadAllBytes(ico);
        int count = BitConverter.ToUInt16(f, 4);
        var grp = new MemoryStream(); var g = new BinaryWriter(grp);
        g.Write((ushort)0); g.Write((ushort)1); g.Write((ushort)count);
        for (int i = 0; i < count; i++) {
          int o = 6 + 16 * i;
          int size = BitConverter.ToInt32(f, o + 8), off = BitConverter.ToInt32(f, o + 12);
          byte[] img = new byte[size]; Array.Copy(f, off, img, 0, size);
          Put(h, RT_ICON, i + 1, lang, img);
          g.Write(f, o, 8);          // 宽、高、色数、保留、平面数、位深
          g.Write(size); g.Write((ushort)(i + 1));
        }
        Put(h, RT_GROUP_ICON, groupId, lang, grp.ToArray());
        log.AppendLine("icon: " + count + " images, group " + groupId);
      }
      var parts = (version + ".0.0.0").Split('.');
      int[] v = new int[4]; for (int i = 0; i < 4; i++) v[i] = int.Parse(parts[i]);
      var dict = new Dictionary<string, string>();
      for (int i = 0; i + 1 < kv.Length; i += 2) dict[kv[i]] = kv[i + 1];
      dict["FileVersion"] = version; dict["ProductVersion"] = version;
      foreach (var r in vers) Put(h, RT_VERSION, r.Key, r.Value, null);
      Put(h, RT_VERSION, 1, verLang, VersionInfo(v, dict, verLang));
      log.AppendLine("version: " + version);
      ok = true;
    } finally {
      if (!EndUpdateResource(h, !ok) && ok) throw new Exception("EndUpdateResource 失败，错误码 " + Marshal.GetLastWin32Error());
    }
    return log.ToString();
  }
}
'@

$kv = @('FileDescription', $Description, 'ProductName', $Product, 'CompanyName', $Company,
  'LegalCopyright', $Copyright, 'OriginalFilename', $OriginalName, 'InternalName', [IO.Path]::GetFileNameWithoutExtension($OriginalName))
$icoPath = if ($Ico) { (Resolve-Path -LiteralPath $Ico).Path } else { '' }
[RuicRes]::Apply((Resolve-Path -LiteralPath $Exe).Path, $icoPath, $Version, $kv)
