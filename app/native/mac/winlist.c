// Hive helper (macOS): prints the on-screen rectangles of other apps' normal windows, so Hive can cut "holes" in its dim
// while a folder is open. Runs as its own process: whatever happens in here can never take Hive down.
//   winlist <hive-pid>   ->  one block per change:  "x y w h" lines (screen points, top-left origin), then "--"
// Bounds only (no Screen Recording permission needed). Exits by itself when its parent (Hive) is gone.
// Build: clang -O2 -arch arm64 -arch x86_64 winlist.c -framework CoreGraphics -framework CoreFoundation -o winlist
#include <CoreGraphics/CoreGraphics.h>
#include <CoreFoundation/CoreFoundation.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static int num(CFDictionaryRef d, CFStringRef k, double *out) {
  CFNumberRef n = (CFNumberRef)CFDictionaryGetValue(d, k);
  return n && CFGetTypeID(n) == CFNumberGetTypeID() && CFNumberGetValue(n, kCFNumberDoubleType, out);
}

int main(int argc, char **argv) {
  long hive = argc > 1 ? atol(argv[1]) : 0; pid_t parent = getppid();
  char last[16384] = "\x01", cur[16384];
  setvbuf(stdout, NULL, _IOFBF, 1 << 16);
  for (;;) {
    if (getppid() != parent) return 0;
    size_t len = 0; cur[0] = 0;
    CFArrayRef arr = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
    if (arr) {
      CFIndex n = CFArrayGetCount(arr);
      for (CFIndex i = 0; i < n && i < 400 && len < sizeof cur - 80; i++) {
        CFDictionaryRef d = (CFDictionaryRef)CFArrayGetValueAtIndex(arr, i); double layer = -1, pid = 0, alpha = 1;
        if (!d || !num(d, kCGWindowLayer, &layer) || layer != 0) continue;       // only normal app windows (not Dock, menu bar, Hive's desktop level)
        if (num(d, kCGWindowOwnerPID, &pid) && (long)pid == hive) continue;
        if (num(d, kCGWindowAlpha, &alpha) && alpha < 0.05) continue;
        CFDictionaryRef bd = (CFDictionaryRef)CFDictionaryGetValue(d, kCGWindowBounds); CGRect r;
        if (!bd || CFGetTypeID(bd) != CFDictionaryGetTypeID() || !CGRectMakeWithDictionaryRepresentation(bd, &r)) continue;
        if (r.size.width < 60 || r.size.height < 40) continue;
        len += (size_t)snprintf(cur + len, sizeof cur - len, "%d %d %d %d\n", (int)r.origin.x, (int)r.origin.y, (int)r.size.width, (int)r.size.height);
      }
      CFRelease(arr);
    }
    if (strcmp(cur, last) != 0) {
      strcpy(last, cur);
      if (fputs(cur, stdout) == EOF || fputs("--\n", stdout) == EOF || fflush(stdout) == EOF) return 0; // Hive closed the pipe
    }
    usleep(100000);
  }
}
