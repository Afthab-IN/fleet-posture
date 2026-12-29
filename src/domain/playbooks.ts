import type { Platform } from './types';

export interface Command {
  label: string;
  shell: 'PowerShell' | 'cmd' | 'zsh' | 'bash' | 'MDM';
  code: string;
}

export interface Playbook {
  ruleId: string;
  /** Rough hands-on time for one device. */
  effort: string;
  steps: string[];
  commands: Partial<Record<Platform, Command[]>>;
  verify: string;
}

/** Remediation playbooks: the steps a technician follows and the commands that do the work. */
export const PLAYBOOKS: Record<string, Playbook> = {
  'ENC-01': {
    ruleId: 'ENC-01',
    effort: '15 min hands-on, encryption runs in the background',
    steps: [
      'Confirm the device is on AC power and the user has saved their work.',
      'Check the current state first. A "suspended" volume only needs protectors re-enabled, not a full encryption.',
      'Start encryption with a recovery password protector so the key can be escrowed.',
      'Escrow the recovery key to the directory before you close the ticket (see ENC-02).',
      'Windows Home cannot take BitLocker policy: upgrade the edition or replace the device (see EDN-01).',
    ],
    commands: {
      windows: [
        { label: 'Check status', shell: 'cmd', code: 'manage-bde -status C:' },
        { label: 'Resume a suspended volume', shell: 'cmd', code: 'manage-bde -protectors -enable C:' },
        {
          label: 'Encrypt with a recovery password',
          shell: 'cmd',
          code: 'manage-bde -on C: -RecoveryPassword -SkipHardwareTest',
        },
        {
          label: 'Same, in PowerShell (XTS-AES 256)',
          shell: 'PowerShell',
          code: 'Enable-BitLocker -MountPoint "C:" -EncryptionMethod XtsAes256 -RecoveryPasswordProtector -UsedSpaceOnly',
        },
      ],
      macos: [
        { label: 'Check status', shell: 'zsh', code: 'fdesetup status' },
        {
          label: 'Turn on FileVault (prompts for the user password)',
          shell: 'zsh',
          code: 'sudo fdesetup enable',
        },
      ],
      linux: [
        {
          label: 'Check for LUKS volumes',
          shell: 'bash',
          code: 'lsblk -o NAME,FSTYPE,MOUNTPOINT | grep -i crypto_LUKS',
        },
        {
          label: 'Inspect the root mapping',
          shell: 'bash',
          code: 'sudo cryptsetup status $(findmnt -no SOURCE /)',
        },
      ],
      ipados: [
        {
          label: 'Require a passcode (turns on Data Protection)',
          shell: 'MDM',
          code: 'Profile: Passcode > Require passcode = On, Minimum length = 6',
        },
      ],
    },
    verify:
      'manage-bde -status shows "Protection On" and "Fully Encrypted", or fdesetup status shows "FileVault is On."',
  },
  'ENC-02': {
    ruleId: 'ENC-02',
    effort: '5 min',
    steps: [
      'List the recovery protectors on the volume and note the RecoveryPassword protector id.',
      'Back the key up to the directory (Entra ID or Active Directory) or rotate it through the MDM.',
      'Confirm the key now shows on the device record in the directory or MDM console.',
    ],
    commands: {
      windows: [
        { label: 'List protectors', shell: 'cmd', code: 'manage-bde -protectors -get C:' },
        {
          label: 'Back up the key to Entra ID',
          shell: 'PowerShell',
          code: '$kp = (Get-BitLockerVolume -MountPoint "C:").KeyProtector | Where-Object KeyProtectorType -eq "RecoveryPassword"\nBackupToAAD-BitLockerKeyProtector -MountPoint "C:" -KeyProtectorId $kp.KeyProtectorId',
        },
        {
          label: 'Back up the key to Active Directory',
          shell: 'PowerShell',
          code: '$kp = (Get-BitLockerVolume -MountPoint "C:").KeyProtector | Where-Object KeyProtectorType -eq "RecoveryPassword"\nBackup-BitLockerKeyProtector -MountPoint "C:" -KeyProtectorId $kp.KeyProtectorId',
        },
      ],
      macos: [
        {
          label: 'Check for an institutional or personal key',
          shell: 'zsh',
          code: 'sudo fdesetup haspersonalrecoverykey && sudo fdesetup hasinstitutionalrecoverykey',
        },
        {
          label: 'Rotate the personal key (escrow profile must be installed)',
          shell: 'zsh',
          code: 'sudo fdesetup changerecovery -personal',
        },
      ],
    },
    verify: 'The recovery key is visible on the device record in the directory or MDM.',
  },
  'PAT-01': {
    ruleId: 'PAT-01',
    effort: '10 min plus reboot',
    steps: [
      'Check when the last update installed and whether a reboot is pending.',
      'Look for a stuck update: low disk space, a paused update ring, or a failed servicing stack.',
      'Install all available updates and reboot during a gap in the clinic schedule.',
      'If the device keeps falling behind, move it to an update ring with a deadline.',
    ],
    commands: {
      windows: [
        {
          label: 'Last installed updates',
          shell: 'PowerShell',
          code: 'Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 5',
        },
        { label: 'Free space on C:', shell: 'PowerShell', code: 'Get-PSDrive C | Select-Object Used,Free' },
        {
          label: 'Install updates (PSWindowsUpdate module)',
          shell: 'PowerShell',
          code: 'Install-Module PSWindowsUpdate -Scope CurrentUser -Force\nGet-WindowsUpdate -MicrosoftUpdate\nInstall-WindowsUpdate -MicrosoftUpdate -AcceptAll -AutoReboot',
        },
      ],
      macos: [
        { label: 'List available updates', shell: 'zsh', code: 'softwareupdate -l' },
        { label: 'Install all and restart', shell: 'zsh', code: 'sudo softwareupdate -ia --restart' },
      ],
      linux: [
        {
          label: 'List upgradable packages',
          shell: 'bash',
          code: 'sudo apt update && apt list --upgradable',
        },
        { label: 'Apply updates', shell: 'bash', code: 'sudo apt full-upgrade -y && sudo needrestart -r a' },
      ],
      ipados: [
        {
          label: 'Schedule an OS update',
          shell: 'MDM',
          code: 'Device action: Update OS > Install ASAP (supervised devices)',
        },
      ],
    },
    verify: 'Last update date is within the threshold on the next check-in.',
  },
  'PAT-02': {
    ruleId: 'PAT-02',
    effort: '10 min plus reboot',
    steps: [
      'List the pending security updates and confirm which are rated Critical.',
      'Install them now; do not wait for the next maintenance window.',
      'If an update breaks a clinical app, raise an exception with a dated vendor fix rather than leaving it silently unpatched.',
    ],
    commands: {
      windows: [
        {
          label: 'Pending security updates',
          shell: 'PowerShell',
          code: '$s = New-Object -ComObject Microsoft.Update.Session\n$s.CreateUpdateSearcher().Search("IsInstalled=0 and Type=\'Software\'").Updates | Where-Object MsrcSeverity -eq "Critical" | Select-Object Title,MsrcSeverity',
        },
        {
          label: 'Install them',
          shell: 'PowerShell',
          code: 'Install-WindowsUpdate -MicrosoftUpdate -Category "Security Updates" -AcceptAll -AutoReboot',
        },
      ],
      macos: [
        { label: 'List recommended updates', shell: 'zsh', code: 'softwareupdate -l --include-config-data' },
        { label: 'Install recommended only', shell: 'zsh', code: 'sudo softwareupdate -i -r --restart' },
      ],
      linux: [
        {
          label: 'Security updates only (dry run)',
          shell: 'bash',
          code: 'sudo unattended-upgrade --dry-run -d',
        },
        { label: 'Apply security updates', shell: 'bash', code: 'sudo unattended-upgrade -d' },
      ],
    },
    verify: 'Pending critical updates count is 0 on the next check-in.',
  },
  'OS-01': {
    ruleId: 'OS-01',
    effort: '1 to 2 hours per device, or a hardware swap',
    steps: [
      'Confirm the current release and whether the hardware can run the supported one.',
      'Windows 11 24H2 to 25H2 is a small enablement package: push it through the feature update ring.',
      'Windows 10 devices: check Windows 11 eligibility (TPM 2.0, supported CPU). Upgrade in place or add to the refresh list.',
      'If a clinical application blocks the upgrade, record an exception with the vendor date and compensating controls.',
    ],
    commands: {
      windows: [
        {
          label: 'Current release',
          shell: 'PowerShell',
          code: 'Get-ComputerInfo -Property OsName,OsVersion,OsBuildNumber,OSDisplayVersion',
        },
        {
          label: 'TPM readiness for Windows 11',
          shell: 'PowerShell',
          code: 'Get-Tpm | Select-Object TpmPresent,TpmReady,ManufacturerVersion',
        },
        { label: 'Secure Boot state', shell: 'PowerShell', code: 'Confirm-SecureBootUEFI' },
      ],
      macos: [
        { label: 'Current release', shell: 'zsh', code: 'sw_vers' },
        { label: 'Available major upgrades', shell: 'zsh', code: 'softwareupdate --list-full-installers' },
      ],
      linux: [
        { label: 'Current release', shell: 'bash', code: 'lsb_release -a' },
        { label: 'Upgrade to the next LTS', shell: 'bash', code: 'sudo do-release-upgrade' },
      ],
      ipados: [
        {
          label: 'Check the device can run the current release',
          shell: 'MDM',
          code: 'Device details > Model > compare with the supported device list',
        },
      ],
    },
    verify: 'OS release appears in the supported catalogue on the next check-in.',
  },
  'MDM-01': {
    ruleId: 'MDM-01',
    effort: '20 min',
    steps: [
      'Find out why the device is unmanaged: never enrolled, enrolment removed, or a personal purchase.',
      'Enrol it using the company enrolment method, or retire it if it is a personal device holding company data.',
      'After enrolment, confirm the baseline profiles installed (encryption, lock, firewall).',
    ],
    commands: {
      windows: [
        { label: 'Directory and MDM join state', shell: 'cmd', code: 'dsregcmd /status' },
        {
          label: 'Enrolment accounts present',
          shell: 'PowerShell',
          code: 'Get-ChildItem HKLM:\\SOFTWARE\\Microsoft\\Enrollments | Get-ItemProperty | Select-Object UPN,ProviderID',
        },
      ],
      macos: [
        { label: 'Enrolment state', shell: 'zsh', code: 'sudo profiles status -type enrollment' },
        { label: 'Re-run automated enrolment', shell: 'zsh', code: 'sudo profiles renew -type enrollment' },
      ],
      linux: [
        {
          label: 'Agent service state',
          shell: 'bash',
          code: 'systemctl status cedarline-mdm-agent --no-pager',
        },
      ],
      ipados: [
        { label: 'Re-enrol', shell: 'MDM', code: 'Erase and re-enrol through Automated Device Enrollment' },
      ],
    },
    verify: 'The device shows as managed with a check-in in the last 24 hours.',
  },
  'EDR-01': {
    ruleId: 'EDR-01',
    effort: '10 min',
    steps: [
      'Check whether the agent is installed, running and tamper-protected.',
      'Force a signature update. If it fails, check the proxy and the agent service account.',
      'If the agent was disabled by a user or an installer, re-enable it and find out how (that is a separate incident).',
    ],
    commands: {
      windows: [
        {
          label: 'Defender health',
          shell: 'PowerShell',
          code: 'Get-MpComputerStatus | Select-Object AMServiceEnabled,RealTimeProtectionEnabled,IsTamperProtected,AntivirusSignatureAge',
        },
        { label: 'Update signatures', shell: 'PowerShell', code: 'Update-MpSignature' },
        {
          label: 'Turn real-time protection back on',
          shell: 'PowerShell',
          code: 'Set-MpPreference -DisableRealtimeMonitoring $false',
        },
      ],
      macos: [
        { label: 'Security extensions loaded', shell: 'zsh', code: 'systemextensionsctl list' },
        {
          label: 'XProtect version',
          shell: 'zsh',
          code: 'system_profiler SPInstallHistoryDataType | grep -A2 XProtect | tail -3',
        },
      ],
      linux: [
        {
          label: 'Agent service state',
          shell: 'bash',
          code: 'systemctl status cedarline-edr --no-pager && journalctl -u cedarline-edr --since "-1d" | tail',
        },
      ],
    },
    verify: 'Agent reports running with signatures less than the threshold age.',
  },
  'FW-01': {
    ruleId: 'FW-01',
    effort: '5 min',
    steps: [
      'Check each firewall profile (Domain, Private, Public on Windows).',
      'Turn the firewall back on and confirm the MDM policy that enforces it is assigned.',
      'Ask why it was off. Usually it was a workaround for a printer or a vendor tool: fix the rule, not the firewall.',
    ],
    commands: {
      windows: [
        {
          label: 'Profile state',
          shell: 'PowerShell',
          code: 'Get-NetFirewallProfile | Select-Object Name,Enabled',
        },
        {
          label: 'Enable all profiles',
          shell: 'PowerShell',
          code: 'Set-NetFirewallProfile -Profile Domain,Private,Public -Enabled True',
        },
      ],
      macos: [
        {
          label: 'State',
          shell: 'zsh',
          code: '/usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate',
        },
        {
          label: 'Enable',
          shell: 'zsh',
          code: 'sudo /usr/libexec/ApplicationFirewall/socketfilterfw --setglobalstate on',
        },
      ],
      linux: [
        { label: 'State', shell: 'bash', code: 'sudo ufw status verbose' },
        { label: 'Enable', shell: 'bash', code: 'sudo ufw default deny incoming && sudo ufw enable' },
      ],
    },
    verify: 'Firewall reports on for every profile at the next check-in.',
  },
  'LCK-01': {
    ruleId: 'LCK-01',
    effort: '5 min (or one policy for the whole site)',
    steps: [
      'Check the effective inactivity limit on the device.',
      'Apply the screen lock policy from the MDM rather than setting it by hand, so it sticks.',
      'Shared front-desk PCs: pair the lock with fast user switching or badge tap so staff do not disable it.',
    ],
    commands: {
      windows: [
        {
          label: 'Current machine inactivity limit (seconds)',
          shell: 'cmd',
          code: 'reg query "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v InactivityTimeoutSecs',
        },
        {
          label: 'Set to 15 minutes',
          shell: 'cmd',
          code: 'reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" /v InactivityTimeoutSecs /t REG_DWORD /d 900 /f',
        },
      ],
      macos: [
        { label: 'Screen lock state', shell: 'zsh', code: 'sysadminctl -screenLock status' },
        {
          label: 'Lock immediately after the screensaver',
          shell: 'zsh',
          code: 'sysadminctl -screenLock immediate -password -',
        },
      ],
      linux: [
        {
          label: 'Lock after 15 minutes idle (GNOME)',
          shell: 'bash',
          code: 'gsettings set org.gnome.desktop.session idle-delay 900\ngsettings set org.gnome.desktop.screensaver lock-enabled true',
        },
      ],
      ipados: [
        {
          label: 'Auto-lock policy',
          shell: 'MDM',
          code: 'Profile: Passcode > Maximum Auto-Lock = 2 minutes',
        },
      ],
    },
    verify: 'Reported lock timeout is at or under the threshold.',
  },
  'ADM-01': {
    ruleId: 'ADM-01',
    effort: '10 min',
    steps: [
      'List every member of the local Administrators group.',
      'Remove everyone except the managed break-glass account (rotated by LAPS or the MDM).',
      'If a user genuinely needs elevation for one app, use an elevation rule for that app, not a standing admin account.',
    ],
    commands: {
      windows: [
        {
          label: 'List local admins',
          shell: 'PowerShell',
          code: 'Get-LocalGroupMember -Group "Administrators" | Select-Object Name,ObjectClass,PrincipalSource',
        },
        {
          label: 'Remove one',
          shell: 'PowerShell',
          code: 'Remove-LocalGroupMember -Group "Administrators" -Member "<account>"',
        },
        {
          label: 'Check LAPS last rotation',
          shell: 'PowerShell',
          code: 'Get-LapsADPassword -Identity $env:COMPUTERNAME -AsPlainText:$false | Select-Object ComputerName,PasswordUpdateTime',
        },
      ],
      macos: [
        { label: 'List admins', shell: 'zsh', code: 'dscl . -read /Groups/admin GroupMembership' },
        { label: 'Remove one', shell: 'zsh', code: 'sudo dseditgroup -o edit -d <account> -t user admin' },
      ],
      linux: [
        { label: 'List sudoers group', shell: 'bash', code: 'getent group sudo' },
        { label: 'Remove one', shell: 'bash', code: 'sudo gpasswd -d <account> sudo' },
      ],
    },
    verify: 'Only the managed break-glass account remains in the admin group.',
  },
  'CHK-01': {
    ruleId: 'CHK-01',
    effort: 'Varies: a phone call or a lost-device process',
    steps: [
      'Contact the assigned user and their manager. Ask where the device is and when it was last used.',
      'If it is in a drawer, have it powered on and connected so it can sync and patch.',
      'If nobody can find it within 5 business days, treat it as lost: remote lock, then wipe, and open a security incident.',
      'Record the outcome on the asset record either way.',
    ],
    commands: {
      windows: [
        {
          label: 'Force a sync once it is online',
          shell: 'PowerShell',
          code: 'Get-ScheduledTask -TaskPath "\\Microsoft\\Windows\\EnterpriseMgmt\\*" | Where-Object TaskName -like "*Schedule #3*" | Start-ScheduledTask',
        },
      ],
      macos: [{ label: 'Force an MDM check-in', shell: 'zsh', code: 'sudo profiles renew -type enrollment' }],
      ipados: [
        {
          label: 'Locate and lock',
          shell: 'MDM',
          code: 'Device action: Enable Lost Mode with a message and the IT phone number',
        },
      ],
    },
    verify: 'Device checks in, or it is formally marked lost with an incident number.',
  },
  'OWN-01': {
    ruleId: 'OWN-01',
    effort: '30 min plus device collection',
    steps: [
      'Confirm the employee status with HR and the last working day.',
      'Disable the account if that has not happened, then arrange return of the device.',
      'Preserve data if Legal or HR has asked for it, otherwise wipe and reimage.',
      'Reassign the device in inventory, or mark it as spare stock with a location.',
    ],
    commands: {
      windows: [
        {
          label: 'Who last signed in',
          shell: 'PowerShell',
          code: 'Get-CimInstance Win32_ComputerSystem | Select-Object UserName',
        },
        { label: 'Factory reset (after data is preserved)', shell: 'cmd', code: 'systemreset -factoryreset' },
      ],
      macos: [
        { label: 'Who last signed in', shell: 'zsh', code: 'last -10' },
        { label: 'Wipe', shell: 'MDM', code: 'Device action: Erase All Content and Settings' },
      ],
      ipados: [
        {
          label: 'Wipe and re-provision',
          shell: 'MDM',
          code: 'Device action: Erase Device, then reassign to the shared intake profile',
        },
      ],
    },
    verify: 'Inventory shows an active owner or spare-stock status.',
  },
  'EDN-01': {
    ruleId: 'EDN-01',
    effort: '20 min, or a hardware swap',
    steps: [
      'Confirm the edition. Retail laptops ship with Home, which cannot join the directory or take BitLocker policy.',
      'Upgrade to Pro with a volume licence key, then join and enrol it.',
      'Until it is upgraded, it should not hold patient data: block it from the EHR through conditional access.',
    ],
    commands: {
      windows: [
        {
          label: 'Edition',
          shell: 'PowerShell',
          code: 'Get-ComputerInfo -Property WindowsProductName,WindowsEditionId',
        },
        {
          label: 'Upgrade edition with a Pro key',
          shell: 'cmd',
          code: 'changepk.exe /ProductKey <PRO-VOLUME-KEY>',
        },
      ],
    },
    verify: 'Edition reports Professional or Enterprise and the device is enrolled.',
  },
  'HW-01': {
    ruleId: 'HW-01',
    effort: 'Planning task',
    steps: [
      'Pull serial numbers and confirm the warranty end date with the manufacturer portal.',
      'Add the device to the next refresh cycle, prioritising clinical and front-desk machines.',
      'If it must stay in service, stage a spare at the site and record an exception until the refresh date.',
    ],
    commands: {
      windows: [
        {
          label: 'Serial number',
          shell: 'PowerShell',
          code: 'Get-CimInstance Win32_BIOS | Select-Object SerialNumber',
        },
      ],
      macos: [
        {
          label: 'Serial number',
          shell: 'zsh',
          code: "system_profiler SPHardwareDataType | awk '/Serial/ {print $4}'",
        },
      ],
      linux: [{ label: 'Serial number', shell: 'bash', code: 'sudo dmidecode -s system-serial-number' }],
    },
    verify: 'Warranty end is in the future or the device is on the approved refresh list.',
  },
};

export function playbookFor(ruleId: string): Playbook {
  const p = PLAYBOOKS[ruleId];
  if (!p) throw new Error(`No playbook for ${ruleId}`);
  return p;
}
