!macro customUnInstall
  ; Hive stores the optional login item as HKCU\Software\Microsoft\Windows\CurrentVersion\Run\Hive.
  ; Remove only Hive's own launcher registration. User layout data is intentionally preserved.
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Hive"
!macroend
