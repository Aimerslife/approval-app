# 临时脚本：分离进程跑 type-check 落盘日志，100 秒看门狗，用后即删
Set-Location 'd:\project\vuetify_approval\vite-project\approval-app'
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c yarn type-check' -RedirectStandardOutput 'tmp-tc-out.txt' -RedirectStandardError 'tmp-tc-err.txt' -PassThru -NoNewWindow
if (-not $p.WaitForExit(100000)) {
  Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
  Write-Output 'TC_TIMEOUT_KILLED'
} else {
  Write-Output "TC_EXIT=$($p.ExitCode)"
}
