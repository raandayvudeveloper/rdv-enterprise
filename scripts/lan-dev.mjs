import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';

function lanIpv4List() {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      const a = iface.address;
      if (
        /^10\./.test(a) ||
        /^192\.168\./.test(a) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(a)
      ) {
        ips.push(a);
      }
    }
  }
  return ips;
}

const port = process.env.PORT || '3000';
const ips = lanIpv4List();
const hasApk = existsSync(resolve(process.env.RDV_DATA_DIR || '.local', 'apk', 'app-debug.apk'));
console.log('Starting RDV Enterprise in LOCAL WI-FI / LAN DEV MODE (RDV_LAN_DEV=1, demo data only)');
if (ips.length) {
  console.log('Tablet / APK server URLs on this Wi-Fi:');
  for (const ip of ips) {
    console.log(`  http://${ip}:${port}`);
    if (hasApk) console.log(`  APK download: http://${ip}:${port}/rdv-cafe-pos.apk`);
  }
} else {
  console.log('No active RFC1918 Wi-Fi/LAN IPv4 interface detected; using loopback only.');
}
console.log('Do NOT use this local dev mode on untrusted public networks or production.');

const child = spawn(process.execPath, ['src/server.mjs'], {
  env: { ...process.env, PORT: String(port), RDV_MODE: 'demo', RDV_LAN_DEV: '1' },
  stdio: 'inherit'
});
child.on('exit', (code) => process.exit(code ?? 0));
