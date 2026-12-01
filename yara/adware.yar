rule popunder_ad_network
{
  meta:
    description = "Addresses of pop-under and click-fraud ad networks, common in adware bundled into TV apps"
  strings:
    $a1 = "propellerads.com" nocase
    $a2 = "exoclick.com" nocase
    $a3 = "hilltopads.net" nocase
    $a4 = "popads.net" nocase
    $a5 = "popcash.net" nocase
    $a6 = "adcash.com" nocase
    $a7 = "juicyads.com" nocase
    $a8 = "trafficjunky.net" nocase
  condition:
    any of them
}

rule background_ad_activity
{
  meta:
    description = "Opens ad pages or clicks them without the person doing anything"
  strings:
    $popunder = /popunder|pop_under|clickunder/ nocase
    $hidden_click = /\.click\(\)[^;]{0,80}(adserver|adsdk|advert)/ nocase
  condition:
    any of them
}
