// Deliberately cannot connect to a live Firebase project.
process.env.RDV_MODE='firebase-emulator';
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
await import('../src/server.mjs');
