rule credential_files
{
  meta:
    description = "Names of files that hold a TV's signing certificate or an installer's login"
  strings:
    $installer_config = "tizenbrewInstallerConfig.json"
    $samsung_cert = ".samsung-cert"
    $samsung_cert_b64 = ".samsung-cert" base64
    $installer_config_split = /["']tizenbrewInstaller["']\s*\+\s*["']Config\.json["']/
    $author_p12 = "author.p12"
    $distributor_p12 = "distributor.p12"
    $tizenbrew_share = "/home/owner/share/tizenbrew"
    $shared_tizenshelf = "/home/owner/share/tizenshelf"
  condition:
    any of them
}
