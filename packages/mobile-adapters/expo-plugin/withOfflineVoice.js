/**
 * Expo Config Plugin (`app.config.ts`) for SolYield Offline AI Voice Interface.
 * Configures Android/iOS microphone permissions and background audio playback for
 * Expo Development Builds / Prebuild (`npx expo prebuild`) running on Hermes.
 *
 * NOTE: Expo Go does not include custom C++ native modules (`whisper.rn`, `onnxruntime-react-native`),
 * so an Expo Development Build (`eas build --profile development` or `expo run:ios|android`) is used.
 */
function withOfflineVoice(config) {
  // iOS Info.plist permissions
  config.ios = config.ios || {};
  config.ios.infoPlist = {
    ...(config.ios.infoPlist || {}),
    NSMicrophoneUsageDescription:
      'SolYield uses the microphone locally on-device for offline field speech recognition.',
    UIBackgroundModes: Array.from(
      new Set([...(config.ios.infoPlist?.UIBackgroundModes || []), 'audio']),
    ),
  };

  // Android Manifest permissions
  config.android = config.android || {};
  const perms = new Set(config.android.permissions || []);
  perms.add('android.permission.RECORD_AUDIO');
  perms.add('android.permission.MODIFY_AUDIO_SETTINGS');
  config.android.permissions = Array.from(perms);

  // Hermes JS engine enabled explicitly
  config.jsEngine = 'hermes';

  return config;
}

module.exports = withOfflineVoice;
