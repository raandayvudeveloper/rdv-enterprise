import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = dirname(here);

function parseArgs(argv) {
  let androidDir = join(appDir, 'android');
  let versionCode = null;
  let versionName = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--android-dir' && argv[i + 1]) {
      androidDir = resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--version-code' && argv[i + 1]) {
      versionCode = Number(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--version-name' && argv[i + 1]) {
      versionName = String(argv[i + 1]).trim();
      i += 1;
    }
  }
  return { androidDir, versionCode, versionName };
}

async function patchMainActivity(androidDir) {
  const mainPath = join(androidDir, 'app', 'src', 'main', 'java', 'com', 'raandayvu', 'pos', 'MainActivity.java');
  let src = await readFile(mainPath, 'utf8');
  if (src.includes('RdvBluetoothPrinterPlugin.class')) {
    return false;
  }
  const registerStmt = '    registerPlugin(com.raandayvu.pos.printer.RdvBluetoothPrinterPlugin.class);\n';
  if (src.includes('super.onCreate(savedInstanceState);')) {
    src = src.replace(
      'super.onCreate(savedInstanceState);',
      `${registerStmt.trim()}\n    super.onCreate(savedInstanceState);`
    );
  } else {
    if (!src.includes('import android.os.Bundle;')) {
      src = src.replace(
        /(package\s+[^;]+;\s*)/,
        '$1\nimport android.os.Bundle;\n'
      );
    }
    const idx = src.lastIndexOf('}');
    if (idx < 0) throw Error('Invalid MainActivity.java structure');
    const overrideBlock =
      '\n  @Override\n' +
      '  public void onCreate(Bundle savedInstanceState) {\n' +
      registerStmt +
      '    super.onCreate(savedInstanceState);\n' +
      '  }\n';
    src = src.slice(0, idx) + overrideBlock + src.slice(idx);
  }
  await writeFile(mainPath, src, 'utf8');
  return true;
}

async function patchManifest(androidDir) {
  const manifestPath = join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  let xml = await readFile(manifestPath, 'utf8');
  const needed = [
    ['android.permission.BLUETOOTH', '<uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />'],
    ['android.permission.BLUETOOTH_ADMIN', '<uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />'],
    ['android.permission.BLUETOOTH_CONNECT', '<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />'],
    ['android.permission.BLUETOOTH_SCAN', '<uses-permission android:name="android.permission.BLUETOOTH_SCAN" />'],
    ['android.permission.ACCESS_FINE_LOCATION', '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />']
  ];
  const toInsert = needed
    .filter(([perm]) => !xml.includes(perm))
    .map(([, tag]) => `  ${tag}`);
  if (!toInsert.length) return 0;
  const appIdx = xml.indexOf('<application');
  if (appIdx < 0) throw Error('Invalid AndroidManifest.xml: missing <application');
  xml = xml.slice(0, appIdx) + toInsert.join('\n') + '\n' + xml.slice(appIdx);
  await writeFile(manifestPath, xml, 'utf8');
  return toInsert.length;
}

async function patchBuildGradle(androidDir, versionCode, versionName) {
  if (!Number.isInteger(versionCode) && !versionName) return false;
  const gradlePath = join(androidDir, 'app', 'build.gradle');
  let src = await readFile(gradlePath, 'utf8');
  let changed = false;
  if (Number.isInteger(versionCode) && versionCode > 0 && /versionCode\s+\d+/.test(src)) {
    const next = src.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
    if (next !== src) { src = next; changed = true; }
  }
  if (versionName && /versionName\s+"[^"]*"/.test(src)) {
    const cleanName = versionName.replace(/"/g, '');
    const next = src.replace(/versionName\s+"[^"]*"/, `versionName "${cleanName}"`);
    if (next !== src) { src = next; changed = true; }
  }
  if (changed) await writeFile(gradlePath, src, 'utf8');
  return changed;
}

async function main() {
  const { androidDir, versionCode, versionName } = parseArgs(process.argv.slice(2));
  const pluginSrc = join(appDir, 'android-plugin', 'RdvBluetoothPrinterPlugin.java');
  const pluginDestDir = join(androidDir, 'app', 'src', 'main', 'java', 'com', 'raandayvu', 'pos', 'printer');
  const pluginDest = join(pluginDestDir, 'RdvBluetoothPrinterPlugin.java');
  await mkdir(pluginDestDir, { recursive: true });
  await copyFile(pluginSrc, pluginDest);

  const mainActivityPatched = await patchMainActivity(androidDir);
  const permissionsAdded = await patchManifest(androidDir);
  const versionPatched = await patchBuildGradle(androidDir, versionCode, versionName);
  console.log(JSON.stringify({
    ok: true,
    androidDir,
    pluginCopied: true,
    mainActivityPatched,
    permissionsAdded,
    versionPatched
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
