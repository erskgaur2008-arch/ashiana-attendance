import type { CapacitorConfig } from "@capacitor/cli";

const role = (process.env.APP_ROLE || "all").toLowerCase();
const variants: Record<string, { appId: string; appName: string }> = {
  admin: { appId: "com.ashianapublicschool.attendance.admin", appName: "Ashiana Admin" },
  staff: { appId: "com.ashianapublicschool.attendance.staff", appName: "Ashiana Staff" },
  driver: { appId: "com.ashianapublicschool.attendance.driver", appName: "Ashiana Driver" },
  transport: { appId: "com.ashianapublicschool.attendance.transport", appName: "Ashiana Transport" },
  student: { appId: "com.ashianapublicschool.attendance.student", appName: "Ashiana Student" },
  counter: { appId: "com.printsetu.counter", appName: "PrintSetu Counter" },
  all: { appId: "com.ashianapublicschool.attendance", appName: "Ashiana Attendance" }
};
const selected = variants[role] || variants.all;

const config: CapacitorConfig = {
  appId: selected.appId,
  appName: selected.appName,
  webDir: "mobile/www",
  android: { backgroundColor: "#064E3B", useLegacyBridge: true },
  plugins: {
    CapacitorHttp: { enabled: true },
    CapacitorPasskey: {
      origin: "https://erskgaur2008-arch.github.io",
      domains: ["erskgaur2008-arch.github.io"],
      autoShim: true
    }
  }
};

export default config;
