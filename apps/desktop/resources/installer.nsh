; Estúdio DJ José Silva (based on AI Music Studio) - custom NSIS hooks (electron-builder)

; Before installing or updating: end a running AI Music Studio and its AI backend (Python) instead of asking the
; user to close them. The backend and its workers run from the app's own environments under %APPDATA%\desktop\engines.
!macro customCheckAppRunning
  nsExec::Exec 'taskkill /F /T /IM "EstudioDJJoseSilva.exe"'
  ; versions before the new name ran as "AI Music Studio.exe"
  nsExec::Exec 'taskkill /F /T /IM "AI Music Studio.exe"'
  nsExec::Exec 'powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Process python*,pythonw* -ErrorAction SilentlyContinue | Where-Object { $$_.Path -like \"*\desktop\engines\*\" } | Stop-Process -Force"'
  Sleep 1000
!macroend

; What Windows shows under Settings > Apps for AI Music Studio: description, project page and help link.
!macro customInstall
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "Comments" "Estúdio DJ José Silva: production and DJ mixing studio with local AI, based on the free AI Music Studio (GPL-3.0)."
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "URLInfoAbout" "https://oficialdjjosesilva.pt"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "HelpLink" "https://github.com/rosanatteixeira0-beep/ai-music-studio"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "URLUpdateInfo" "https://github.com/rosanatteixeira0-beep/ai-music-studio/releases"
  ; a new installation (not an update): the app opens the setup assistant on its next start, whatever is on the PC.
  ; Two marks: one in the user's app data (Electron's userData is always per user, also for an "all users"
  ; installation, where $APPDATA would be ProgramData) and an installation id next to the app, which the app compares
  ; with the last id it has seen (works even when the installer runs as another user, e.g. an administrator).
  ${ifNot} ${isUpdated}
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}
    CreateDirectory "$APPDATA\desktop"
    FileOpen $0 "$APPDATA\desktop\setup-pending" w
    FileWrite $0 "1"
    FileClose $0
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
    System::Call 'kernel32::GetSystemTimeAsFileTime(*l .r1)'
    FileOpen $0 "$INSTDIR\install-id" w
    FileWrite $0 "$1"
    FileClose $0
  ${endIf}
  DetailPrint "Estúdio DJ José Silva installed. On the first start the setup assistant installs the AI features."
!macroend

; Uninstall: ask whether the AI engines, downloaded models and settings go too, so that a new installation starts like
; the very first one (with the setup assistant). Never on an update (the old version is uninstalled silently then) and
; "No" in a silent uninstall. The songs and projects (Music\AI Music Studio, Documents) always stay.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Remover também os motores de IA, os modelos de IA descarregados e as definições do Estúdio DJ José Silva (vários GB)?$\r$\n$\r$\nAs tuas músicas e projetos ficam.$\r$\n$\r$\n---$\r$\n$\r$\nAlso remove the AI engines, the downloaded AI models and the settings of Estúdio DJ José Silva (several GB)?$\r$\n$\r$\nYour songs and projects stay." /SD IDNO IDNO keepData
      DetailPrint "Removing the AI engines, models and settings..."
      nsExec::Exec 'powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Process python*,pythonw* -ErrorAction SilentlyContinue | Where-Object { $$_.Path -like \"*\desktop\*\" } | Stop-Process -Force"'
      ; Electron's userData is per user, also for an "all users" installation
      ${if} $installMode == "all"
        SetShellVarContext current
      ${endif}
      RMDir /r "$APPDATA\desktop"
      RMDir /r "$PROFILE\.ai-music-studio\models"
      RMDir /r "$PROFILE\.ai-music-studio\hf"
      ${if} $installMode == "all"
        SetShellVarContext all
      ${endif}
    keepData:
  ${endIf}
!macroend
