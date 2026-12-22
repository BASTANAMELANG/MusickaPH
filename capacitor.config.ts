const config = {
  appId: 'com.musickaph.app',
  appName: 'MusickaPH',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    // Allow the web content to draw edge-to-edge under system bars
    // and enable swipe-back edge gesture.
    allowMixedContent: true,
    captureInput: true,
    // Keep web contents alive when app is backgrounded so audio keeps playing.
    webContentsDebuggingEnabled: false,
    backgroundColor: '#000000',
  },
};

export default config;
