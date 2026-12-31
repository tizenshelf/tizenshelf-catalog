// What a native app (.tpk) does in its own files: .NET code (.dll, begins with MZ) and ARM libraries
// (.so, begins with ELF). .NET keeps its texts as UTF-16, so the other rules here do not see them.

import "elf"

private rule native_file
{
  condition:
    uint16(0) == 0x5a4d or uint32(0) == 0x464c457f
}

rule native_talks_to_debug_bridge
{
  meta:
    description = "Names the TV itself (127.0.0.1) and the port of its debug bridge, 26101: can install and remove apps"
  strings:
    $local1 = "127.0.0.1" ascii wide
    $local2 = "localhost" ascii wide fullword
    $local3 = "Loopback" ascii fullword
    $text = "26101" ascii wide fullword
    // the number as code: .NET, ARM and Thumb, as it is and with its bytes swapped for connect()
    $dotnet = { 20 F5 65 00 00 }
    $arm = { F5 ( 05 | 15 | 25 | 35 | 45 | 55 | 65 | 75 | 85 | 95 | A5 | B5 | C5 | E5 ) 06 E3 }
    $arm_swapped = { 65 ( 05 | 15 | 25 | 35 | 45 | 55 | 65 | 75 | 85 | 95 | A5 | B5 | C5 | E5 ) 0F E3 }
    $thumb = { 46 F2 F5 5? }
    $thumb_swapped = { 4F F2 65 5? }
  condition:
    native_file and any of ($local*) and any of ($text, $dotnet, $arm, $arm_swapped, $thumb, $thumb_swapped)
}

rule native_talks_to_the_store
{
  meta:
    description = "Names the TV itself (127.0.0.1) and the port of the TizenShelf store's service, 2790"
  strings:
    $local1 = "127.0.0.1" ascii wide
    $local2 = "localhost" ascii wide fullword
    $local3 = "Loopback" ascii fullword
    $text1 = "127.0.0.1:2790" ascii wide fullword
    $text2 = "localhost:2790" ascii wide fullword
    $dotnet = { 20 E6 0A 00 00 }
    $arm = { E6 ( 0A | 1A | 2A | 3A | 4A | 5A | 6A | 7A | 8A | 9A | AA | BA | CA | EA ) 00 E3 }
    $arm_swapped = { 0A ( 06 | 16 | 26 | 36 | 46 | 56 | 66 | 76 | 86 | 96 | A6 | B6 | C6 | E6 ) 0E E3 }
    $thumb = { 40 F6 E6 2? }
    $thumb_swapped = { 4E F2 0A 6? }
  condition:
    native_file and (any of ($text*) or (any of ($local*) and any of ($dotnet, $arm, $arm_swapped, $thumb, $thumb_swapped)))
}

rule native_starts_programs
{
  meta:
    description = "Can start another program or a shell on the TV"
  strings:
    $shell1 = "/bin/sh" ascii wide
    $shell2 = "/bin/bash" ascii wide
    $dotnet = "ProcessStartInfo" ascii fullword
    // where the list of symbols cannot be read: the names between two zero bytes, as that list keeps them
    $c = /\x00(system|popen|execve?|execvp|execvpe|execlp?|execle|posix_spawnp?)\x00/
  condition:
    native_file and (
      any of ($shell*) or
      (uint16(0) == 0x5a4d and $dotnet) or
      for any symbol in elf.symtab: (symbol.name matches /^(system|popen|execve?|execvp|execvpe|execlp?|execle|posix_spawnp?)$/) or
      for any symbol in elf.dynsym: (symbol.name matches /^(system|popen|execve?|execvp|execvpe|execlp?|execle|posix_spawnp?)$/) or
      (uint32(0) == 0x464c457f and elf.dynsym_entries == 0 and elf.symtab_entries == 0 and $c)
    )
}

rule native_names_install_tools
{
  meta:
    description = "Names Samsung's own tools or calls that install, remove or start apps"
  strings:
    $a1 = "vd_appinstall" ascii wide
    $a2 = "vd_appuninstall" ascii wide
    $a3 = "appuninstall" ascii wide fullword
    $a4 = "pkgcmd" ascii wide fullword
    $a5 = "wascmd" ascii wide fullword
    $a6 = "tpk-backend" ascii wide
    $a7 = "wgt-backend" ascii wide
    $a8 = "app_launcher" ascii wide fullword
    $a9 = /package_manager_request_(un)?install/ ascii wide
    $a10 = /pkgmgr_client_(un)?install/ ascii wide
    $a11 = "sdbd" ascii wide fullword
  condition:
    native_file and any of them
}

rule native_hides_its_code
{
  meta:
    description = "A library that is packed, or whose list of sections was removed: tools cannot read it well"
  strings:
    $upx = "UPX!"
  condition:
    uint32(0) == 0x464c457f and
    ($upx or (uint8(4) == 1 and uint16(0x30) == 0) or (uint8(4) == 2 and uint16(0x3c) == 0))
}
