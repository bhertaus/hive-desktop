HIVE DESKTOP — macOS personal build
Universal (Apple Silicon + Intel) | macOS 12 or newer

INSTALL
1. Open Hive-<version>-mac.dmg and drag Hive onto the Applications folder.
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
