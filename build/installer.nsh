; Registers Recon Browser as a web browser, so Windows can offer it under
; Settings > Apps > Default apps. Nothing here makes it the default: only the
; person at the computer can do that, in Windows.
; SHELL_CONTEXT is HKCU for a one-person install and HKLM for an all-users one.

; Turns away a computer the browser doesn't support, before anything is written (recon-core system-check).
; An install already there is left as it is.
!include "${PROJECT_DIR}\src\main\core\system-check\system-check.nsh"
!macro preInit
  !insertmacro reconSystemCheck
!macroend

!define RB_ID "ReconBrowser"
!define RB_CLIENT "Software\Clients\StartMenuInternet\${RB_ID}"
!define RB_URL_TYPE "ReconBrowserURL"
!define RB_HTML_TYPE "ReconBrowserHTML"
!define RB_EXE "$INSTDIR\${APP_EXECUTABLE_FILENAME}"

; The icon the shortcuts show. An update keeps the shortcuts, and Windows keeps the
; picture it first drew for "the .exe, icon 0". A file named after the art makes it
; draw again whenever the art changes. The name ends with the start of icon.ico's
; SHA-256: tests/test_issue86_shortcut_icons.mjs says what to write after a change.
!define RB_ICON_PREFIX "recon-browser-icon-"
!define RB_ICON_FILE "${RB_ICON_PREFIX}6ad84934.ico"

; "--" ends the options: what Windows passes in is read only as an address or a file
!macro rbOpenType TYPE NAME
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TYPE}" "" "${NAME}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TYPE}" "FriendlyTypeName" "${NAME}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TYPE}\DefaultIcon" "" "${RB_EXE},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TYPE}\Application" "ApplicationName" "Recon Browser"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TYPE}\Application" "ApplicationIcon" "${RB_EXE},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${TYPE}\shell\open\command" "" '"${RB_EXE}" -- "%1"'
!macroend

; Deletes a key only when it holds nothing at all: no value, not even a default one,
; and no key inside it. Not "DeleteRegKey /ifempty": that also takes a key with values.
!macro rbDeleteIfBare KEY
  Push $R9
  ClearErrors
  EnumRegValue $R9 SHELL_CONTEXT "${KEY}" 0
  ${if} ${Errors}
    EnumRegKey $R9 SHELL_CONTEXT "${KEY}" 0
    ${if} $R9 == ""
      DeleteRegKey SHELL_CONTEXT "${KEY}"
    ${endIf}
  ${endIf}
  Pop $R9
!macroend

; Spells a path in full, so that one written the short way (RUNNER~1) still matches.
; A path that doesn't exist stays as it is. Uses $1 and $8.
!macro rbLongPath VAR REG
  StrCpy $8 ""
  System::Call 'kernel32::GetLongPathNameW(w ${REG}, w .r8, i ${NSIS_MAX_STRLEN}) i .r1'
  ${if} $1 <> 0
    StrCpy ${VAR} "$8"
  ${endIf}
!macroend

; Points one existing shortcut at the icon file. The .lnk is opened and saved, not
; remade, so its AppUserModelID, arguments and hotkey stay. Left alone: a shortcut
; that is missing (the person deleted it), one that starts another program, and one
; whose icon the person chose.
; In: $3 the shortcut. Uses $0-$2 and $4-$9.
!macro rbRepointShortcut
  ${if} ${FileExists} "$3"
    StrCpy $0 0
    StrCpy $2 0
    ; CLSID_ShellLink, IID_IShellLinkW
    System::Call 'ole32::CoCreateInstance(g "{00021401-0000-0000-C000-000000000046}", p 0, i 1, g "{000214F9-0000-0000-C000-000000000046}", *p .r0) i .r1'
    ${if} $0 P<> 0
      ; IPersistFile
      System::Call '$0->0(g "{0000010B-0000-0000-C000-000000000046}", *p .r2) i .r1'
      ${if} $2 P<> 0
        System::Call '$2->5(w r3, i 2) i .r1' ; Load
        ${if} $1 = 0
          StrCpy $5 ""
          StrCpy $6 ""
          System::Call '$0->3(w .r5, i ${NSIS_MAX_STRLEN}, p 0, i 0) i .r1' ; GetPath
          System::Call '$0->16(w .r6, i ${NSIS_MAX_STRLEN}, *i .r7) i .r1' ; GetIconLocation
          ExpandEnvStrings $6 "$6"
          StrLen $8 "$INSTDIR\${RB_ICON_PREFIX}"
          StrCpy $9 "$6" $8
          StrCpy $4 "${RB_EXE}"
          !insertmacro rbLongPath $4 r4
          !insertmacro rbLongPath $5 r5
          ${if} $5 == $4
            !insertmacro rbLongPath $6 r6
            ${if} $6 == ""
            ${orIf} $6 == $4
            ${orIf} $9 == "$INSTDIR\${RB_ICON_PREFIX}"
              StrCpy $4 "$INSTDIR\${RB_ICON_FILE}"
              System::Call '$0->17(w r4, i 0) i .r1' ; SetIconLocation
              System::Call '$2->6(p 0, i 1) i .r1' ; Save
              ; SHCNE_UPDATEITEM, SHCNF_PATHW
              System::Call 'shell32::SHChangeNotify(i 0x2000, i 5, w r3, p 0)'
            ${endIf}
          ${endIf}
        ${endIf}
        System::Call '$2->2()' ; Release
      ${endIf}
      System::Call '$0->2()'
    ${endIf}
  ${endIf}
!macroend

!macro rbRefreshShortcuts
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  Push $8
  Push $9
  File "/oname=$INSTDIR\${RB_ICON_FILE}" "${BUILD_RESOURCES_DIR}\icon.ico"

  StrCpy $3 "$newStartMenuLink"
  !insertmacro rbRepointShortcut
  StrCpy $3 "$newDesktopLink"
  !insertmacro rbRepointShortcut

  ; The taskbar pin belongs to the person running this, also in an all-users install.
  ; Pins are matched by what they start, as their file names vary.
  SetShellVarContext current
  StrCpy $R8 "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
  ${if} $installMode == "all"
    SetShellVarContext all
  ${endIf}
  FindFirst $R9 $R7 "$R8\*.lnk"
  ${doWhile} $R7 != ""
    StrCpy $3 "$R8\$R7"
    !insertmacro rbRepointShortcut
    FindNext $R9 $R7
  ${loop}
  FindClose $R9

  Pop $9
  Pop $8
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; The file that tells other Recon Towers apps this one is installed, so they find it before it
; has ever been run. The app writes the same file at every start. Spec: docs/design/the-suite.md
; in rt-story-tracker. It is the person's own copy: %APPDATA% of whoever runs this, also in an
; all-users install.
!define RB_LINK_FILE "Recon Towers\app-link\installed\recon-browser.json"

; Writes the file with the path in forward slashes, which Windows reads as well and which
; needs no escaping in JSON. A path with letters outside plain ASCII is left to the app: the
; installer would write it in the wrong encoding.
!macro rbWriteInstalledFile
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  StrCpy $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  StrCpy $1 ""
  StrCpy $2 0
  ${doWhile} $2 < 1024
    StrCpy $3 $0 1 $2
    ${if} $3 == ""
      ${exitDo}
    ${endIf}
    ${if} $3 == "\"
      StrCpy $3 "/"
    ${endIf}
    StrCpy $1 "$1$3"
    IntOp $2 $2 + 1
  ${loop}
  ; US-ASCII (code page 20127): was a character replaced?
  StrCpy $4 0
  System::Call 'kernel32::WideCharToMultiByte(i 20127, i 0, w r0, i -1, p 0, i 0, p 0, *i .r4) i .r3'
  ${if} $4 = 0
    SetShellVarContext current
    CreateDirectory "$APPDATA\Recon Towers\app-link\installed"
    ClearErrors
    FileOpen $4 "$APPDATA\${RB_LINK_FILE}" w
    ${ifNot} ${Errors}
      FileWrite $4 '{$\r$\n  "id": "recon-browser",$\r$\n  "name": "Recon Browser",$\r$\n  "version": "${VERSION}",$\r$\n  "launch": "$1",$\r$\n  "protocol": 1$\r$\n}$\r$\n'
      FileClose $4
    ${endIf}
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro customInstall
  !insertmacro rbWriteInstalledFile
  Push $R7
  Push $R8
  Push $R9
  !insertmacro rbRefreshShortcuts
  Pop $R9
  Pop $R8
  Pop $R7

  !insertmacro rbOpenType "${RB_URL_TYPE}" "Recon Browser Web Address"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${RB_URL_TYPE}" "URL Protocol" ""
  !insertmacro rbOpenType "${RB_HTML_TYPE}" "Recon Browser HTML Document"

  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}" "" "Recon Browser"
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\DefaultIcon" "" "${RB_EXE},0"
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\shell\open\command" "" '"${RB_EXE}"'
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\Capabilities" "ApplicationName" "Recon Browser"
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\Capabilities" "ApplicationIcon" "${RB_EXE},0"
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\Capabilities" "ApplicationDescription" "A privacy-hardened web browser from Recon Towers"
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\Capabilities\StartMenu" "StartMenuInternet" "${RB_ID}"
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\Capabilities\URLAssociations" "http" "${RB_URL_TYPE}"
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\Capabilities\URLAssociations" "https" "${RB_URL_TYPE}"
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\Capabilities\FileAssociations" ".htm" "${RB_HTML_TYPE}"
  WriteRegStr SHELL_CONTEXT "${RB_CLIENT}\Capabilities\FileAssociations" ".html" "${RB_HTML_TYPE}"

  ; Listed under "Open with" for these files. Their current program is left alone.
  WriteRegStr SHELL_CONTEXT "Software\Classes\.htm\OpenWithProgids" "${RB_HTML_TYPE}" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.html\OpenWithProgids" "${RB_HTML_TYPE}" ""

  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "${RB_ID}" "${RB_CLIENT}\Capabilities"

  ; Tell Windows the list of programs changed
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

; Up to 1.20.0 "Make Default" wrote these for whoever pressed it, and Windows ignored them.
; Removed only while they still start this install. Uses SHELL_CONTEXT, set to the current user.
!macro rbForgetOldDefault PROTOCOL
  Push $0
  Push $1
  Push $2
  ClearErrors
  ReadRegStr $0 SHELL_CONTEXT "Software\Classes\${PROTOCOL}\shell\open\command" ""
  StrCpy $1 '"${RB_EXE}"'
  StrLen $2 $1
  StrCpy $0 $0 $2
  ${if} $0 == $1
    DeleteRegKey SHELL_CONTEXT "Software\Classes\${PROTOCOL}\shell\open\command"
    !insertmacro rbDeleteIfBare "Software\Classes\${PROTOCOL}\shell\open"
    !insertmacro rbDeleteIfBare "Software\Classes\${PROTOCOL}\shell"
    ReadRegStr $0 SHELL_CONTEXT "Software\Classes\${PROTOCOL}" ""
    ${if} $0 == "URL:${PROTOCOL}"
      DeleteRegValue SHELL_CONTEXT "Software\Classes\${PROTOCOL}" ""
      DeleteRegValue SHELL_CONTEXT "Software\Classes\${PROTOCOL}" "URL Protocol"
      !insertmacro rbDeleteIfBare "Software\Classes\${PROTOCOL}"
    ${endIf}
  ${endIf}
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro customUnInstall
  ; An update runs the old uninstaller first. Keeping the entries means Windows
  ; does not forget that someone chose Recon Browser.
  ${ifNot} ${isUpdated}
    DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "${RB_ID}"
    DeleteRegKey SHELL_CONTEXT "${RB_CLIENT}"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\${RB_URL_TYPE}"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\${RB_HTML_TYPE}"
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.htm\OpenWithProgids" "${RB_HTML_TYPE}"
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.html\OpenWithProgids" "${RB_HTML_TYPE}"
    ; Keys that only installing had made are removed too
    !insertmacro rbDeleteIfBare "Software\Classes\.htm\OpenWithProgids"
    !insertmacro rbDeleteIfBare "Software\Classes\.htm"
    !insertmacro rbDeleteIfBare "Software\Classes\.html\OpenWithProgids"
    !insertmacro rbDeleteIfBare "Software\Classes\.html"
    ; Not on an update: the new version is about to be installed, and until it next ran
    ; the other apps would list this one as not installed
    SetShellVarContext current
    Delete "$APPDATA\${RB_LINK_FILE}"
    !insertmacro rbForgetOldDefault "http"
    !insertmacro rbForgetOldDefault "https"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend

; The app is open while its installer or uninstaller runs. It is asked to close, the way its own close button does, so it
; can ask about unsaved edits; it is never ended while it still has a window. Processes of the app with no window at all
; (a helper left behind, the connector Claude Desktop starts) hold its files too and have nothing to save: those are ended.
!macro RtApp _SCRIPT
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "$$all = @(Get-CimInstance -ClassName Win32_Process | ? { $$_.ExecutablePath -eq $$env:RT_APP_EXE } | % { Get-Process -Id $$_.ProcessId -ErrorAction SilentlyContinue }); $$open = @($$all | ? { $$_.MainWindowHandle -ne 0 }); ${_SCRIPT}"`
  Pop $R0
!macroend
; The path comes from CIM: the installer is 32-bit, and 32-bit PowerShell can't read a 64-bit program's Get-Process path.
; $R0: 0 = not running, 10 = running with a window, 11 = running without one
!macro RtLook
  ${If} $IsPowerShellAvailable == 0
    !insertmacro RtApp "if ($$open.Count) { exit 10 } elseif ($$all.Count) { exit 11 } else { exit 0 }"
  ${Else}
    nsExec::Exec `"$CmdPath" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
    Pop $R0
    ${If} $R0 == 0
      StrCpy $R0 10
    ${Else}
      StrCpy $R0 0
    ${EndIf}
  ${EndIf}
!macroend
!macro RtAskToClose
  ${If} $IsPowerShellAvailable == 0
    !insertmacro RtApp "$$open | % { taskkill /PID $$_.Id }; exit 0"
  ${Else}
    nsExec::Exec `"$CmdPath" /C taskkill /FI "USERNAME eq %USERNAME%" /IM "${APP_EXECUTABLE_FILENAME}"`
    Pop $R0
  ${EndIf}
!macroend

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  System::Call 'kernel32::SetEnvironmentVariable(t "RT_APP_EXE", t "$INSTDIR\${APP_EXECUTABLE_FILENAME}")'
  ; After Restart to update the app is already quitting: give it a moment.
  ${If} ${isUpdated}
    StrCpy $R1 0
    rtWaitForUpdate:
      !insertmacro RtLook
      ${If} $R0 == 10
      ${AndIf} $R1 < 10
        IntOp $R1 $R1 + 1
        Sleep 1000
        Goto rtWaitForUpdate
      ${EndIf}
  ${EndIf}

  rtCheck:
    !insertmacro RtLook
    ${If} $R0 == 0
      Goto rtClosed
    ${EndIf}
    ${If} $R0 == 11
      !insertmacro RtApp "$$all | ? { $$_.MainWindowHandle -eq 0 } | Stop-Process -Force; exit 0"
      Sleep 800
      Goto rtCheck
    ${EndIf}
    ${If} ${Silent}
      ; Nobody to ask: try once, and leave the app alone if it has a question of its own on screen.
      !insertmacro RtAskToClose
      StrCpy $R1 0
      rtWaitSilent:
        Sleep 1000
        IntOp $R1 $R1 + 1
        !insertmacro RtLook
        ${If} $R0 != 10
          Goto rtCheck
        ${EndIf}
        IntCmp $R1 15 0 rtWaitSilent
      SetErrorLevel 2
      Quit
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${PRODUCT_NAME} is open. Save your work, then choose Retry to close it, or Cancel." IDRETRY rtRetry
    SetErrorLevel 2
    Quit
  rtRetry:
    !insertmacro RtAskToClose
    StrCpy $R1 0
    rtWait:
      Sleep 1000
      IntOp $R1 $R1 + 1
      !insertmacro RtLook
      ${If} $R0 == 10
      ${AndIf} $R1 < 8
        Goto rtWait
      ${EndIf}
    Goto rtCheck
  rtClosed:
!macroend

; The old version's uninstaller failed: offer to install over it, in place of an error code.
!macro RtUninstallFailed _ID
  IfErrors 0 +3
  DetailPrint "The old uninstaller could not be started."
  Return
  ${If} $R0 != 0
    DetailPrint "The old uninstaller ended with $R0."
    MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "The old version of ${PRODUCT_NAME} couldn't be removed.$\r$\n$\r$\nChoose OK to install the new version over it. Your documents and settings are kept. Or choose Cancel to stop." /SD IDOK IDOK rtOverwrite${_ID}
    SetErrorLevel 2
    Quit
    rtOverwrite${_ID}:
    ClearErrors
  ${EndIf}
!macroend
!macro customUnInstallCheck
  !insertmacro RtUninstallFailed A
!macroend
!macro customUnInstallCheckCurrentUser
  !insertmacro RtUninstallFailed B
!macroend

