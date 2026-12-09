; Registers Recon Browser as a web browser, so Windows can offer it under
; Settings > Apps > Default apps. Nothing here makes it the default: only the
; person at the computer can do that, in Windows.
; SHELL_CONTEXT is HKCU for a one-person install and HKLM for an all-users one.

!define RB_ID "ReconBrowser"
!define RB_CLIENT "Software\Clients\StartMenuInternet\${RB_ID}"
!define RB_URL_TYPE "ReconBrowserURL"
!define RB_HTML_TYPE "ReconBrowserHTML"
!define RB_EXE "$INSTDIR\${APP_EXECUTABLE_FILENAME}"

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
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend
