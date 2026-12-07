import { encode58mmReceipt, encode58mmZRead } from './escpos.js';

const STORAGE_KEY = 'rdv_bt_printer_pref';

function loadPref() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch { return null; }
}
function savePref(pref) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(pref)); } catch {}
}

class BtPrinterManager {
  constructor() {
    const saved = loadPref();
    this.connectedDevice = saved || null;
    this.webCharacteristic = null;
    this.lastJob = null;
  }

  nativePlugin() {
    return typeof window !== 'undefined' ? window.Capacitor?.Plugins?.RdvBluetoothPrinter || null : null;
  }

  transportName() {
    if (this.nativePlugin()) return 'Capacitor BT Classic';
    if (typeof navigator !== 'undefined' && navigator.bluetooth) return 'Web Bluetooth / Simulator';
    return '58mm ESC/POS Simulator';
  }

  statusSummary() {
    if (this.connectedDevice?.name) {
      return `${this.transportName()} · ${this.connectedDevice.name}${this.lastJob ? ` · Last ${this.lastJob.byteLength} B` : ''}`;
    }
    return `${this.transportName()} (Ready)${this.lastJob ? ` · Last ${this.lastJob.byteLength} B` : ''}`;
  }

  async connect() {
    const cap = this.nativePlugin();
    if (cap) {
      const list = await cap.listPairedPrinters();
      const printers = list?.printers || [];
      if (!printers.length) throw Error('No paired 58mm Bluetooth printer found in Android Settings');
      const target = printers.find((p) => /58|pos|thermal|mpt|rp|printer/i.test(p.name || '')) || printers[0];
      await cap.connect({ address: target.address });
      this.connectedDevice = { mode: 'capacitor', name: target.name || target.address, address: target.address };
      savePref(this.connectedDevice);
      return this.connectedDevice;
    }

    if (typeof navigator !== 'undefined' && navigator.bluetooth) {
      try {
        const device = await navigator.bluetooth.requestDevice({
          acceptAllDevices: true,
          optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb', '49535343-fe7d-4ae5-8fa9-9fafd205e455']
        });
        const server = await device.gatt.connect();
        const services = await server.getPrimaryServices();
        for (const svc of services) {
          const chars = await svc.getCharacteristics();
          const writable = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
          if (writable) {
            this.webCharacteristic = writable;
            break;
          }
        }
        this.connectedDevice = { mode: 'web-bluetooth', name: device.name || 'BLE 58mm Printer', address: device.id };
        savePref(this.connectedDevice);
        return this.connectedDevice;
      } catch {
        // User cancelled BLE picker or desktop simulator fallback requested
      }
    }

    this.connectedDevice = { mode: 'simulator', name: 'RDV-BT58-SIM (32-col ESC/POS)', address: 'LOCAL-SIM-58MM' };
    savePref(this.connectedDevice);
    return this.connectedDevice;
  }

  async autoReconnect() {
    const cap = this.nativePlugin();
    if (!cap || this.connectedDevice?.mode !== 'capacitor' || !this.connectedDevice?.address) {
      return { reconnected: false, skipped: true };
    }
    try {
      await cap.connect({ address: this.connectedDevice.address });
      return { reconnected: true, device: this.connectedDevice };
    } catch (err) {
      return { reconnected: false, error: err?.message || 'Bluetooth reconnect failed' };
    }
  }

  async sendRaw(encoded) {
    const cap = this.nativePlugin();
    if (cap && this.connectedDevice?.mode === 'capacitor') {
      try {
        await cap.connect({ address: this.connectedDevice.address });
        await cap.printRawBase64({ base64: encoded.base64 });
      } catch {
        await cap.connect({ address: this.connectedDevice.address });
        await cap.printRawBase64({ base64: encoded.base64 });
      }
      this.lastJob = {
        mode: 'capacitor',
        printedAt: new Date().toISOString(),
        columns: encoded.columns,
        byteLength: encoded.bytes.length,
        text: encoded.text
      };
      return this.lastJob;
    }

    if (this.webCharacteristic) {
      const chunkSize = 180;
      for (let i = 0; i < encoded.bytes.length; i += chunkSize) {
        const slice = encoded.bytes.slice(i, i + chunkSize);
        if (this.webCharacteristic.properties.writeWithoutResponse) {
          await this.webCharacteristic.writeValueWithoutResponse(slice);
        } else {
          await this.webCharacteristic.writeValue(slice);
        }
      }
      this.lastJob = {
        mode: 'web-bluetooth',
        printedAt: new Date().toISOString(),
        columns: encoded.columns,
        byteLength: encoded.bytes.length,
        text: encoded.text
      };
      return this.lastJob;
    }

    if (!this.connectedDevice) await this.connect();
    this.lastJob = {
      mode: 'simulator',
      printedAt: new Date().toISOString(),
      columns: encoded.columns,
      byteLength: encoded.bytes.length,
      text: encoded.text
    };
    return this.lastJob;
  }

  async printReceipt(receipt, meta = {}) {
    return this.sendRaw(encode58mmReceipt(receipt, meta));
  }

  async printZRead(summary, meta = {}) {
    return this.sendRaw(encode58mmZRead(summary, meta));
  }
}

export const btPrinter = new BtPrinterManager();
