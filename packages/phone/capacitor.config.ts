import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'dev.openhut.app',
  appName: 'OpenHut',
  webDir: '../app/dist',
  appendUserAgent: 'OpenHutPhone',
  ios: { scrollEnabled: false, contentInset: 'never' },
  server: { allowNavigation: ['*'] },
  loggingBehavior: 'debug',
  plugins: {
    Keyboard: { resize: 'none' },
    SplashScreen: { launchAutoHide: true, launchShowDuration: 10000, launchFadeOutDuration: 200 },
  },
}

export default config
