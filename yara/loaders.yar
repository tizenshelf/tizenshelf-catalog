rule obfuscated_js_loader
{
  meta:
    description = "JavaScript that decodes and runs a hidden payload"
  strings:
    $eval_atob = /eval\s*\(\s*atob\s*\(/ nocase
    $indirect_eval = /\(\s*0\s*,\s*eval\s*\)\s*\(\s*atob/ nocase
    $func_atob = /Function\s*\(\s*atob\s*\(/ nocase
    $eval_concat = /\[\s*["']ev["']\s*\+\s*["']al["']\s*\]/
    $func_unescape = "eval(unescape(" nocase
    $packer = "eval(function(p,a,c,k,e,d)"
    $from_char = /eval\(String\.fromCharCode\([0-9, ]{20,}\)\)/
    $hex_names = /_0x[0-9a-f]{4,6}\(/
  condition:
    any of ($eval_atob, $indirect_eval, $eval_concat, $func_atob, $func_unescape, $packer, $from_char) or #hex_names > 40
}

rule dynamic_import_from_data_url
{
  meta:
    description = "Code that imports or loads a script from a data URL or a decoded string"
  strings:
    $import_data = /import\(\s*["']data:(text|application)\/javascript/
    $script_data = /createElement\(["']script["']\)[^;]{0,200}\.src\s*=\s*["']data:/
  condition:
    any of them
}
