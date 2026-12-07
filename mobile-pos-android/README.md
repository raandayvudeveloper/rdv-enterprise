# RDV Cafe POS — Android Tablet APK & 58mm Bluetooth Wrapper

This Capacitor 6 workspace wraps the offline-capable **RDV Cafe POS** static web bundle (`../public/`) into a native Android tablet APK with a **Bluetooth Classic SPP 58mm ESC/POS** printer plugin ([RdvBluetoothPrinterPlugin.java](android-plugin/RdvBluetoothPrinterPlugin.java)).

> [!NOTE]
> OpenJDK 21 is present, while the **Android SDK (`ANDROID_HOME`) + Gradle** toolchain is required on a build machine to compile a signed `.apk`. All JavaScript ESC/POS encoding, IndexedDB multi-day queueing, and backend sync protocols are locally verified here.

## Build & Install Steps (On a Machine with Android Studio / Android SDK)
1. Install Capacitor dependencies and sync web assets from `../public/`:
   ```sh
   cd mobile-pos-android
   npm install
   npm run cap:add
   ```
2. Automatically wire the native Bluetooth 58mm printer plugin and permissions (idempotent):
   ```sh
   npm run cap:configure
   ```
   This copies `RdvBluetoothPrinterPlugin.java`, registers `RdvBluetoothPrinterPlugin.class` in `MainActivity.java`, and adds Android 12+ Bluetooth permissions to `AndroidManifest.xml`.
3. Configure the Wi-Fi LAN or Staging Server URL:
   - To test over office Wi-Fi against your PC: run `npm run dev:lan` (from the root `rdv-enterprise` folder), allow Node.js on your private Windows Firewall prompt if shown, and note the printed `http://<YOUR-PC-IP>:3000` URL.
   - In **RDV Cafe POS** Sign In screen on the tablet, expand **Tablet / Staging Server URL**, enter `http://<YOUR-PC-IP>:3000` (for LAN test) or your HTTPS Staging URL, and tap **Save & Test Connection**.
   - `capacitor.config.json` uses `"androidScheme": "http"` with `"cleartext": true` so Android 9+ WebViews allow local Wi-Fi `http://<LAN-IP>:3000` API calls during LAN development (disable `"cleartext"` for HTTPS production builds).
4. Build the debug APK (`npm run apk:debug` or GitHub Actions `.github/workflows/ci-and-apk.yml`):
   ```sh
   npm run apk:debug
   # Output: android/app/build/outputs/apk/debug/app-debug.apk
   ```
4. Tablet + Printer Setup:
   - Pair your **58mm Bluetooth thermal printer** in Android Settings once.
   - Open **RDV Cafe POS**, sign in while online, tap **Cache Signed Catalog** (valid 30 days; older catalogs still sync cleanly with a controlled `offline-stale-snapshot` audit flag), and tap **Connect 58mm BT**.
   - Even if internet drops for days or the tablet restarts, tap **Continue in Offline POS Mode** on boot to keep ringing up cash sales, applying discounts, printing 58mm receipts, and recording tablet logs in **IndexedDB** until internet returns and **Sync Queued Sales & Logs** uploads in chunks.
