param([Parameter(Mandatory=$true)][string]$ScriptPath, [string[]]$UploadPaths = @())
$ErrorActionPreference = 'Stop'
$d = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('crm-ssh-' + [guid]::NewGuid().ToString('N')))
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls.exe $d.FullName /grant:r ('*'+$sid+':(OI)(CI)(F)') /inheritance:r | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Falha ao proteger diretório temporário.' }
$k = Join-Path $d.FullName 'crm.key'
try {
 Copy-Item -LiteralPath 'C:/Dev/crm_aster/chaves/pocket base crm abr/chave de acesso/ssh-key-2026-10-13.key' -Destination $k
 foreach ($path in $UploadPaths) {
   $resolved = (Resolve-Path -LiteralPath $path).Path
   scp.exe -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -i $k $resolved 'opc@164.152.38.135:/opt/abr-crm-aster/'
   if ($LASTEXITCODE -ne 0) { throw 'Falha ao enviar arquivo.' }
 }
 Get-Content -LiteralPath $ScriptPath | ssh.exe -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -i $k opc@164.152.38.135 "tr -d '\r' | bash -se"
 if ($LASTEXITCODE -ne 0) { throw 'Comando remoto falhou.' }
} finally {
 if (Test-Path -LiteralPath $k) { Remove-Item -LiteralPath $k }
 Remove-Item -LiteralPath $d.FullName
}
