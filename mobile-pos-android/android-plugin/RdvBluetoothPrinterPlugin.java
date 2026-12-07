package com.raandayvu.pos.printer;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "RdvBluetoothPrinter",
    permissions = {
        @Permission(
            alias = "bluetooth",
            strings = {
                Manifest.permission.BLUETOOTH,
                Manifest.permission.BLUETOOTH_ADMIN,
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_SCAN
            }
        )
    }
)
public class RdvBluetoothPrinterPlugin extends Plugin {
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private BluetoothSocket activeSocket;
    private String activeAddress;

    private boolean ensureBtPermission(PluginCall call, String callbackName) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                getPermissionState("bluetooth") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetooth", call, callbackName);
            return false;
        }
        return true;
    }

    @PermissionCallback
    private void onListPermissions(PluginCall call) {
        if (getPermissionState("bluetooth") == PermissionState.GRANTED) {
            listPairedPrinters(call);
        } else {
            call.reject("Bluetooth permission denied");
        }
    }

    @PluginMethod
    public void listPairedPrinters(PluginCall call) {
        if (!ensureBtPermission(call, "onListPermissions")) return;
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Bluetooth adapter is disabled");
            return;
        }
        JSArray printers = new JSArray();
        try {
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            if (bonded != null) {
                for (BluetoothDevice dev : bonded) {
                    JSObject item = new JSObject();
                    item.put("name", dev.getName() != null ? dev.getName() : dev.getAddress());
                    item.put("address", dev.getAddress());
                    printers.put(item);
                }
            }
            JSObject res = new JSObject();
            res.put("printers", printers);
            call.resolve(res);
        } catch (SecurityException ex) {
            call.reject("Bluetooth permission required: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String address = call.getString("address");
        if (address == null || address.trim().isEmpty()) {
            call.reject("Printer Bluetooth address is required");
            return;
        }
        if (!ensureBtPermission(call, "onListPermissions")) return;
        ioExecutor.execute(() -> {
            try {
                if (activeSocket != null && activeSocket.isConnected() && address.equals(activeAddress)) {
                    JSObject ok = new JSObject();
                    ok.put("connected", true);
                    ok.put("address", activeAddress);
                    call.resolve(ok);
                    return;
                }
                closeSocket();
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                if (adapter == null || !adapter.isEnabled()) {
                    call.reject("Bluetooth adapter is disabled");
                    return;
                }
                BluetoothDevice device = adapter.getRemoteDevice(address.trim());
                BluetoothSocket socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                adapter.cancelDiscovery();
                socket.connect();
                activeSocket = socket;
                activeAddress = address.trim();
                JSObject ok = new JSObject();
                ok.put("connected", true);
                ok.put("address", activeAddress);
                call.resolve(ok);
            } catch (Exception ex) {
                closeSocket();
                call.reject("Failed to connect to Bluetooth printer: " + ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void printRawBase64(PluginCall call) {
        String rawB64 = call.getString("base64");
        if (rawB64 == null || rawB64.isEmpty()) {
            call.reject("base64 ESC/POS payload is required");
            return;
        }
        final byte[] payload = Base64.decode(rawB64, Base64.DEFAULT);
        ioExecutor.execute(() -> {
            try {
                if (activeSocket == null || !activeSocket.isConnected()) {
                    call.reject("Printer is not connected");
                    return;
                }
                OutputStream out = activeSocket.getOutputStream();
                out.write(payload);
                out.flush();
                JSObject ok = new JSObject();
                ok.put("bytesWritten", payload.length);
                call.resolve(ok);
            } catch (Exception ex) {
                closeSocket();
                call.reject("Bluetooth print failed: " + ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        ioExecutor.execute(() -> {
            closeSocket();
            call.resolve();
        });
    }

    private void closeSocket() {
        if (activeSocket != null) {
            try {
                activeSocket.close();
            } catch (IOException ignored) {
            }
        }
        activeSocket = null;
        activeAddress = null;
    }
}
