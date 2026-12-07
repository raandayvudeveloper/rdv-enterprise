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
3. Configure the Staging / LAN Server URL:
   - In **RDV Cafe POS** Sign In screen, expand **Tablet / Staging Server URL**, enter your HTTPS Staging (or LAN `http://192.168.x.x:3000`) backend URL, and tap **Save & Test Connection**.
   - On the server side for cross-origin APK requests, pass `RDV_ALLOWED_ORIGINS=https://localhost` (`androidScheme: "https"`).
4. Build the debug APK (`npm run apk:debug` or GitHub Actions `.github/workflows/ci-and-apk.yml`):
   ```sh
   npm run apk:debug
   # Output: android/app/build/outputs/apk/debug/app-debug.apk
   ```
4. Tablet + Printer Setup:
   - Pair your **58mm Bluetooth thermal printer** in Android Settings once.
   - Open **RDV Cafe POS**, sign in while online, tap **Cache Signed Catalog** (valid 30 days; older catalogs still sync cleanly with a controlled `offline-stale-snapshot` audit flag), and tap **Connect 58mm BT**.
   - Even if internet drops for days or the tablet restarts, tap **Continue in Offline POS Mode** on boot to keep ringing up cash sales, applying discounts, printing 58mm receipts, and recording tablet logs in **IndexedDB** until internet returns and **Sync Queued Sales & Logs** uploads in chunks.
