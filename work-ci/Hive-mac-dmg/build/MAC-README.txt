HIVE DESKTOP — macOS personal build
Two downloads, one per chip | macOS 12 or newer

INSTALL
0. Pick your file: Apple menu → About This Mac. "Chip: Apple M1/M2/M3/M4" → Hive-<version>-mac-arm64.dmg.
   "Processor: Intel" → Hive-<version>-mac-x64.dmg.
1. Open the .dmg and drag Hive onto the Applications folder.
2. Open Applications and double-click Hive. macOS will say it "can't be verified"
   (this build is ad-hoc signed, not notarized by Apple). Click Done / Cancel, then:
     macOS 15 Sequoia and newer: System Settings → Privacy & Security → scroll down →
       "Hive was blocked" → Open Anyway → enter your password → Open.
     macOS 14 and older: right-click (Control-click) Hive → Open → Open.
   Or, one Terminal line instead of the steps above:
     xattr -dr com.apple.quarantine /Applications/Hive.app
3. You only do this once. Hive lives on your desktop and in the menu bar (hexagon icon).
   It has no Dock icon unless Settings is open.

WHAT'S DIFFERENT FROM WINDOWS
• While a folder is open, your other windows stay bright and usable (like Windows); only the bare desktop dims.
• Hexagons sit just above Finder's desktop icons and below every app window, on every Space.
• Search shortcut: ⌃ ⌥ Space (Control-Option-Space). Settings shows the one in use.
• Add apps lists /Applications, ~/Applications, /System/Applications and Steam games.
• Organize my desktop moves apps and files into Documents/Hive/<folder>; links (.webloc)
  and symlinks are repaired; Finder aliases follow by themselves. Undo puts everything back.
• "Hide desktop icons" switches off Finder's desktop icons (Finder restarts once). It stays
  off until you turn it back on in Hive. To restore by hand:
     defaults write com.apple.finder CreateDesktop -bool true; killall Finder
• Open at login: Settings → Open Hive at login.

YOUR DATA
~/Library/Application Support/Hive (layout, icons, logs, backups). Delete Hive from
Applications to uninstall; delete that folder too if you want your layout gone.
