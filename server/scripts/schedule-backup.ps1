# Registers a daily Windows Task Scheduler job that runs `npm run backup` in the server folder.
# If the computer was off at the scheduled time, it runs as soon as possible after (StartWhenAvailable).
# Run once:   powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1
# Remove:     Unregister-ScheduledTask -TaskName GTM-Backup -Confirm:$false
$server = Split-Path -Parent $PSScriptRoot
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c cd /d `"$server`" && npm run backup >> backups\backup.log 2>&1"
$trigger = New-ScheduledTaskTrigger -Daily -At "22:00"
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
New-Item -ItemType Directory -Force "$server\backups" | Out-Null
Register-ScheduledTask -TaskName "GTM-Backup" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Host "Scheduled GTM-Backup daily at 22:00 (runs when available if missed). Log: $server\backups\backup.log"
