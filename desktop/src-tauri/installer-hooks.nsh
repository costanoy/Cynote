; Tauri's own fileAssociations config only writes the classic .ext -> ProgID
; -> shell\open\command chain. That's enough for Explorer to double-click-open
; a .cyte file, but Windows' "Open with" picker and Settings > Default apps
; both read from a separate set of keys (OpenWithProgids + RegisteredApplications)
; that Tauri doesn't populate - without them Cynote is invisible in those UIs
; even though the association technically exists. These are plain registry
; writes (no external processes), unlike the earlier taskbar-pin attempt that
; hung the installer by shelling out to PowerShell.
;
; Every update runs this too, so whatever got in the way since is undone then.
!define CYTE_EXTS "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.cyte"

!macro NSIS_HOOK_POSTINSTALL
  ; Tauri writes the command without quotes around the program, which breaks
  ; on a Windows user name with a space in it.
  WriteRegStr HKCU "Software\Classes\Nota Cynote\shell\open\command" "" '"$INSTDIR\desktop.exe" "%1"'
  WriteRegNone HKCU "Software\Classes\.cyte\OpenWithProgids" "Nota Cynote"
  WriteRegStr HKCU "Software\Classes\Applications\desktop.exe" "FriendlyAppName" "Cynote"
  WriteRegStr HKCU "Software\Classes\Applications\desktop.exe\SupportedTypes" ".cyte" ""
  WriteRegStr HKCU "Software\Classes\Applications\desktop.exe\shell\open\command" "" '"$INSTDIR\desktop.exe" "%1"'
  WriteRegStr HKCU "Software\RegisteredApplications" "Cynote" "Software\Cynote\Capabilities"
  WriteRegStr HKCU "Software\Cynote\Capabilities" "ApplicationName" "Cynote"
  WriteRegStr HKCU "Software\Cynote\Capabilities" "ApplicationDescription" "Bloco de notas Cynote"
  WriteRegStr HKCU "Software\Cynote\Capabilities\FileAssociations" ".cyte" "Nota Cynote"

  ; A .cyte opened once through "Open with > Choose another app" leaves a
  ; cyte_auto_file handler listed for the type. While it is listed, Windows
  ; asks which app to use on every double-click instead of opening Cynote
  ; (tested on Windows 11: unlisting it makes the double-click open directly).
  DeleteRegValue HKCU "${CYTE_EXTS}\OpenWithProgids" "cyte_auto_file"
  ; Whatever still points at that handler opens this Cynote.
  ReadRegStr $0 HKCU "Software\Classes\cyte_auto_file\shell\open\command" ""
  ${If} $0 != ""
    WriteRegStr HKCU "Software\Classes\cyte_auto_file\shell\open\command" "" '"$INSTDIR\desktop.exe" "%1"'
  ${EndIf}

  ; A default picked for .cyte before Cynote registered it (Notepad, say)
  ; would keep winning over the association above. .cyte is Cynote's own
  ; format: give it back to Cynote.
  ReadRegStr $0 HKCU "${CYTE_EXTS}\UserChoice" "ProgId"
  ${If} $0 != ""
  ${AndIf} $0 != "Nota Cynote"
  ${AndIf} $0 != "cyte_auto_file"
  ${AndIf} $0 != "Applications\desktop.exe"
    DeleteRegKey HKCU "${CYTE_EXTS}\UserChoice"
  ${EndIf}

  System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegValue HKCU "Software\Classes\.cyte\OpenWithProgids" "Nota Cynote"
  DeleteRegKey HKCU "Software\Classes\Applications\desktop.exe"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Cynote"
  DeleteRegKey HKCU "Software\Cynote"
!macroend
