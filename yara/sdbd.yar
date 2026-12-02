rule sdbd_protocol
{
  meta:
    description = "Talks the TV's debug bridge protocol: can relaunch or replace apps signed with the TV's certificate"
  strings:
    $connect = "CNXN" fullword
    $host_banner = "host::"
    $shell = "shell:" fullword
    $debug = /0 debug [A-Za-z0-9]{10}\./
    $debug_split = /["']0 debug ["']\s*\+/
    $install = "vd_appinstall"
    $uninstall = "vd_appuninstall"
    $port = /\b2610[01]\b/
  condition:
    $debug or $debug_split or $install or $uninstall or 2 of ($connect, $host_banner, $shell, $port)
}
