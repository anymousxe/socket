; Takes back what "Make default" signed up for (desktop/system.js).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\SocketHTML"
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Socket"
    DeleteRegValue HKCU "Software\RegisteredApplications" "Socket"
  ${endIf}
!macroend
