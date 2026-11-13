# Hive icon extractor: asks the Windows shell for each file's real icon at high resolution
# (IShellItemImageFactory, icon-only, 256px) and saves PNGs. Works for .exe, .lnk, .url, any file.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File icons.ps1 -OutDir <dir> -Size 256 -Paths <p1> <p2> ...
# Prints one line per path: OK|<path>|<png>  or  ERR|<path>|<message>
param([string]$OutDir, [int]$Size = 256, [string]$ListFile)
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public static class HiveIcon {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx; public int cy; public SIZE(int x,int y){cx=x;cy=y;} }
  [DllImport("shell32.dll", CharSet=CharSet.Unicode, PreserveSig=false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int bmType, bmWidth, bmHeight, bmWidthBytes; public ushort bmPlanes, bmBitsPixel; public IntPtr bmBits; }
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int c, ref BITMAP bm);
  [DllImport("gdi32.dll")] static extern int GetBitmapBits(IntPtr h, int c, byte[] bits);
  const int SIIGBF_BIGGERSIZEOK = 0x1, SIIGBF_ICONONLY = 0x4;
  public static void Save(string path, string png, int size) {
    IShellItemImageFactory f;
    SHCreateItemFromParsingName(path, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out f);
    IntPtr hbm;
    int hr = f.GetImage(new SIZE(size, size), SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK, out hbm);
    if (hr != 0) throw new Exception("GetImage 0x" + hr.ToString("X"));
    try {
      BITMAP bm = new BITMAP(); GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), ref bm);
      int w = bm.bmWidth, h = bm.bmHeight; byte[] px = new byte[w * h * 4];
      GetBitmapBits(hbm, px.Length, px); // 32bpp premultiplied BGRA, top-down
      using (Bitmap b = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
        BitmapData d = b.LockBits(new Rectangle(0,0,w,h), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        // un-premultiply so edges are not dark-fringed
        for (int i = 0; i < px.Length; i += 4) { int a = px[i+3]; if (a > 0 && a < 255) { for (int k=0;k<3;k++) px[i+k] = (byte)Math.Min(255, px[i+k]*255/a); } }
        Marshal.Copy(px, 0, d.Scan0, px.Length); b.UnlockBits(d);
        // trim transparent margin (small legacy icons arrive centred in a big empty canvas)
        int x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if (px[(y*w+x)*4+3] > 8) { if (x<x0)x0=x; if (x>x1)x1=x; if (y<y0)y0=y; if (y>y1)y1=y; }
        if (x1 < 0) { b.Save(png, ImageFormat.Png); return; }
        int side = Math.Max(x1-x0+1, y1-y0+1); int cx = (x0+x1+1)/2, cy = (y0+y1+1)/2;
        if (side >= w - 8) { b.Save(png, ImageFormat.Png); return; }
        using (Bitmap o = new Bitmap(side, side, PixelFormat.Format32bppArgb))
        using (Graphics g = Graphics.FromImage(o)) {
          g.DrawImage(b, new Rectangle(0,0,side,side), new Rectangle(cx-side/2, cy-side/2, side, side), GraphicsUnit.Pixel);
          o.Save(png, ImageFormat.Png);
        }
      }
    } finally { DeleteObject(hbm); }
  }
}
'@
New-Item -ItemType Directory -Force $OutDir | Out-Null
$paths = Get-Content -LiteralPath $ListFile -Encoding UTF8
foreach ($p in $paths) {
  if (-not $p) { continue }
  $p = $p.Replace('/', '\')
  $md5 = [System.Security.Cryptography.MD5]::Create()
  $hash = ([BitConverter]::ToString($md5.ComputeHash([Text.Encoding]::UTF8.GetBytes($p.ToLower() + "|$Size")))).Replace('-','').Substring(0,16)
  $png = Join-Path $OutDir "$hash.png"
  try { [HiveIcon]::Save($p, $png, $Size); [Console]::Out.WriteLine("OK|$p|$png") }
  catch { [Console]::Out.WriteLine("ERR|$p|" + $_.Exception.Message) }
}

