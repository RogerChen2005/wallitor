export const permissionsZh = {
  permissionsTitle: '数据权限',
  permissionsImport:
    '默认开启图标避让、跨屏联动和指针位置，并允许读取声明的数据，如音频频谱和图标位置。应用前可在「个性化」的「壁纸属性」和「数据权限」中关闭。',
  permissionsHint:
    '开关立即生效，仅适用于此版本的壁纸。撤销后停止共享，无法收回壁纸已复制的数据。预览只使用模拟数据。',
  permissionsCount: '已允许 {granted}/{requested}',
  permissionsRevoke: '全部撤销',
  permissionsReading: '正在读取数据权限…',
  permissionsChanged: '壁纸内容已更改，请重新读取并核对权限。',
  permissionsFailed: '数据权限操作失败，请重试并核对当前授权。',
  invalidApi: '此壁纸的 API 声明无效或版本不受支持。',
  permissionsConfirm: '允许「{name}」读取{channel}？',
  permissionsAllow: '允许',
  permissionsAudioBadge: '已允许读取{channels}',
  permissionsIconsBadge: '已允许读取桌面图标位置',
  permissionsTheme: '系统主题',
  permissionsThemeHint: '跟随 Windows 应用的深色或浅色模式。',
  permissionsAccent: '系统强调色',
  permissionsAccentHint: '提供 Windows 当前的强调色，让壁纸配色与系统保持一致。',
  permissionsLanguage: '显示语言',
  permissionsLanguageHint: '提供当前 Windows 显示语言，例如 zh-CN。',
  permissionsTimeFormat: '时间格式',
  permissionsTimeFormatHint: '跟随 Windows 的 12 小时制或 24 小时制设置。',
  permissionsAccessibility: '辅助功能设置',
  permissionsAccessibilityHint: '提供高对比度和减少动态效果的开关状态。',
  permissionsLoad: '系统负载',
  permissionsLoadHint: '约每 2 秒提供整机 CPU 和内存使用率，不含进程信息。',
  permissionsPower: '电源状态',
  permissionsPowerHint: '提供供电方式和剩余电量（若有电池）。',
  permissionsUptime: '系统运行时间',
  permissionsUptimeHint: '提供 Windows 自上次启动以来经过的秒数。',
  permissionsWorkArea: '屏幕工作区',
  permissionsWorkAreaHint: '提供当前屏幕可用区域的位置和大小，方便壁纸避开任务栏。',
  permissionsAudio: '音频频谱',
  permissionsAudioHint:
    '每秒最多 20 次提供播放设备的 32 段频谱和强度，可能反映通话和通知声。不含原始音频，不使用麦克风。',
  permissionsBeat: '音频节拍',
  permissionsBeatHint:
    '每秒最多 20 次提供播放音频的低频强度及增幅，可能反映通话和通知声。不含原始音频，不使用麦克风。',
  permissionsIcons: '单个图标位置',
  permissionsIconsHint: '约每 2 秒检查画面内每个桌面项的位置。可看出排列习惯，不含名称和路径。'
}

export const permissionsEn: Record<keyof typeof permissionsZh, string> = {
  permissionsTitle: 'Data permissions',
  permissionsImport:
    'Icon avoidance, display sync, pointer position and declared data such as audio spectrum and icon positions are on by default. Review Wallpaper properties and Data permissions under Personalize before applying.',
  permissionsHint:
    'Changes apply immediately to this version of the wallpaper. Revoking access stops new data but cannot recall copies. Previews use simulated data only.',
  permissionsCount: '{granted}/{requested} allowed',
  permissionsRevoke: 'Revoke all',
  permissionsReading: 'Reading data permissions…',
  permissionsChanged: 'The wallpaper changed. Reload and review its permissions.',
  permissionsFailed: 'Could not read or save permissions. Retry to check the current grants.',
  invalidApi: 'The wallpaper API declaration is invalid or its version is unsupported.',
  permissionsConfirm: 'Allow “{name}” to read {channel}?',
  permissionsAllow: 'Allow',
  permissionsAudioBadge: '{channels} allowed',
  permissionsIconsBadge: 'Desktop icon positions allowed',
  permissionsTheme: 'System theme',
  permissionsThemeHint: 'Follow the light or dark mode for Windows apps.',
  permissionsAccent: 'System accent color',
  permissionsAccentHint: 'Share the current Windows accent color so the wallpaper can match it.',
  permissionsLanguage: 'Display language',
  permissionsLanguageHint: 'Share the current Windows display language, such as en-US.',
  permissionsTimeFormat: 'Time format',
  permissionsTimeFormatHint: 'Follow the Windows preference for a 12-hour or 24-hour clock.',
  permissionsAccessibility: 'Accessibility settings',
  permissionsAccessibilityHint: 'Share whether high contrast and reduced motion are enabled.',
  permissionsLoad: 'System usage',
  permissionsLoadHint:
    'Share total CPU and memory usage about every 2 seconds. No process details.',
  permissionsPower: 'Power status',
  permissionsPowerHint: 'Share the power source and battery level, if available.',
  permissionsUptime: 'System uptime',
  permissionsUptimeHint: 'Share the number of seconds since Windows last started.',
  permissionsWorkArea: 'Display work area',
  permissionsWorkAreaHint:
    'Share the position and size of the usable area on this display so the wallpaper can avoid the taskbar.',
  permissionsAudio: 'Audio spectrum',
  permissionsAudioHint:
    'Share 32 bands and intensity up to 20 times per second. Activity can reflect calls and alerts. No raw audio or microphone access.',
  permissionsBeat: 'Audio beat',
  permissionsBeatHint:
    'Share bass levels and their increases up to 20 times per second. Activity can reflect calls and alerts. No raw audio or microphone access.',
  permissionsIcons: 'Individual icon positions',
  permissionsIconsHint:
    'Check each visible desktop item’s position about every 2 seconds. This reveals the layout but excludes names and paths.'
}
