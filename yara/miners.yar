rule crypto_miner
{
  meta:
    description = "Strings of in-browser and command-line crypto miners"
  strings:
    $stratum = "stratum+tcp://" nocase
    $stratum_ssl = "stratum+ssl://" nocase
    $coinhive = "CoinHive.Anonymous" nocase
    $authedmine = "authedmine.com" nocase
    $webminepool = "webminepool" nocase
    $cryptonight = "cryptonight" nocase
    $xmrig = "xmrig" nocase
    $minero = "minero.cc" nocase
    $stratum_b64 = "stratum+tcp://" base64
    $stratum_wide = "stratum+tcp://" wide
  condition:
    any of them
}
