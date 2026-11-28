import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Android packaging. Change `appId` before creating the Firebase project: the
 * Android app registered in Firebase must use exactly this id, and it cannot be
 * changed after publishing to Google Play.
 */
const config: CapacitorConfig = {
  appId: "com.spideyos.app",
  appName: "Spidey OS",
  webDir: "dist",
  backgroundColor: "#182B3A",
  plugins: {
    LocalNotifications: {
      // Add a white, transparent "ic_stat_spidey" drawable in android/app/src/main/res
      // to replace the default status-bar icon, then set smallIcon: "ic_stat_spidey".
      iconColor: "#176B67",
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
