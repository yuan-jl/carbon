/**
 * electron-builder afterPack hook
 * 目标：尽可能缩小 mac 包体积，删除不必要的 Electron 本地化资源。
 *
 * 说明：
 * - Electron Framework.framework/Resources 下包含大量 *.lproj/locale.pak
 * - 对于本项目，保留中文/英文即可（可按需扩展）
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function safeRm(targetPath) {
  try {
    fs.rmSync(targetPath, { recursive: true, force: true });
    // eslint-disable-next-line no-console
    console.log('[afterPack] removed:', targetPath);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[afterPack] remove failed:', targetPath, e && e.message);
  }
}

module.exports = async function afterPack(context) {
  try {
    const platform = context.electronPlatformName; // 'darwin' | 'win32' | 'linux'
    if (platform !== 'darwin') return;

    const productFilename = context.packager.appInfo.productFilename;
    const appPath = path.join(context.appOutDir, `${productFilename}.app`);

    const electronResDir = path.join(
      appPath,
      'Contents',
      'Frameworks',
      'Electron Framework.framework',
      'Versions',
      'A',
      'Resources'
    );

    if (!fs.existsSync(electronResDir)) {
      console.warn('[afterPack] Electron resources dir not found:', electronResDir);
      return;
    }

    // 保留语言：英文 + 简中 + 繁中
    const keep = new Set(['en.lproj', 'zh_CN.lproj', 'zh_TW.lproj', 'en_GB.lproj']);
    const entries = fs.readdirSync(electronResDir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (!ent.name.endsWith('.lproj')) continue;
      if (keep.has(ent.name)) continue;
      safeRm(path.join(electronResDir, ent.name));
    }

    // 关键：删掉 .lproj 会改变包内容，必须重新签名，否则用户会看到“应用已损坏”
    // 这里使用 ad-hoc 签名（sign = '-'），不需要开发者证书。
    const codesign = '/usr/bin/codesign';
    if (fs.existsSync(codesign)) {
      const args = ['--force', '--deep', '--sign', '-', '--timestamp=none', appPath];
      const res = spawnSync(codesign, args, { stdio: 'inherit' });
      if (res.status !== 0) {
        console.warn('[afterPack] codesign failed with status:', res.status);
      } else {
        console.log('[afterPack] codesign ok:', appPath);
      }
    } else {
      console.warn('[afterPack] codesign not found, skip re-sign:', codesign);
    }
  } catch (e) {
    // 不让瘦身脚本影响打包成功率
    console.warn('[afterPack] unexpected error:', e && e.message);
  }
};

