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

!macro customInstall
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
  ${endIf}
!macroend
