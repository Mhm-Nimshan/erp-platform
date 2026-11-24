<#
  Removes the node_modules junctions created by agent-setup.ps1 WITHOUT touching their targets.
  Run from the worktree root BEFORE finishing (and before any recursive delete of the worktree):
      powershell.exe -NoProfile -File scripts/agent-cleanup.ps1
  `rmdir` (no /s) on a junction deletes only the link. A recursive delete that follows the link would destroy the main
  checkout's node_modules, so never use rm -rf / Remove-Item -Recurse on a worktree that still has these links.
#>
$ErrorActionPreference = 'Stop'
$wt = (Get-Location).Path
foreach ($rel in @('node_modules', 'apps\api\node_modules')) {
  $link = Join-Path $wt $rel
  if (Test-Path $link) {
    $item = Get-Item $link -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { cmd.exe /c rmdir "$link"; Write-Host "removed link $rel" }
    else { Write-Host "$rel is a real directory; left alone" }
  }
}
