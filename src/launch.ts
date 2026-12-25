// Only the desktop WebView receives this per-launch capability from its parent.
const host = window as Window & { __iclareLaunch?: string };
const launch = host.__iclareLaunch;
delete host.__iclareLaunch;
export const nativeHeaders: Record<string, string> =
  launch && location.origin === "http://127.0.0.1:4198"
    ? { "x-iclare-launch": launch }
    : {};
