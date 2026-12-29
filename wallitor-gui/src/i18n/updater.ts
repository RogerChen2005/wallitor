export const updaterZh = {
  silentUpdate: '后台自动更新',
  silentUpdateHint:
    '启动检查发现新版时，后台下载并验证安装包。空闲 30 秒且没有未完成操作时，自动安装并重启。推迟后可从标题栏重新下载。',
  silentUpdateUnavailable:
    '自动更新需要带更新验证公钥的正式安装版。便携版和未配置密钥的版本可手动下载更新。',
  updateDownloading: '正在下载 Wallitor {version}',
  updateVerifying: '正在验证 Wallitor {version} 的签名',
  updateReady: 'Wallitor {version} 已就绪，空闲后将自动重启',
  updateInstalling: '正在安装 Wallitor {version}',
  updateDownloadFailed: '无法下载、验证或启动更新。请从发布页手动下载。',
  deferUpdate: '暂不更新'
}

export const updaterEn: Record<keyof typeof updaterZh, string> = {
  silentUpdate: 'Update automatically in the background',
  silentUpdateHint:
    'Download and verify updates found at startup. Install and restart after 30 seconds of inactivity when no work is pending. Use the title bar to retry a deferred update.',
  silentUpdateUnavailable:
    'Automatic updates require an installed build with a verification key. Portable builds and builds without a key can still update manually.',
  updateDownloading: 'Downloading Wallitor {version}',
  updateVerifying: 'Verifying the Wallitor {version} signature',
  updateReady: 'Wallitor {version} is ready. The app will restart when idle.',
  updateInstalling: 'Installing Wallitor {version}',
  updateDownloadFailed:
    'Could not download, verify or launch the update. Download it from the release page.',
  deferUpdate: 'Update later'
}
