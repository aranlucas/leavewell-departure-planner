import { HardDrive, RotateCcw, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";

export default function WorkspaceFooter({ onReset, setNotice }: WorkspaceFooterProps) {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [offlineReady, setOfflineReady] = useState(false);
  useEffect(() => {
    const change = () => setOffline(!navigator.onLine);

    const cacheFailure = () =>
      setNotice("Offline caching failed. Keep this tab open, or reload online to retry.");

    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    window.addEventListener("offline-cache-error", cacheFailure);

    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker.ready
        .then(() => setOfflineReady(true))
        .catch(() => setOfflineReady(false));
    }

    return () => {
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
      window.removeEventListener("offline-cache-error", cacheFailure);
    };
  }, [setNotice]);

  return (
    <footer className="app-footer">
      <span>
        {offline ? (
          <>
            <WifiOff size={14} />
            Offline · all calculations stay on this device
          </>
        ) : (
          <>
            <HardDrive size={14} />
            {offlineReady
              ? "Available offline · inputs stay on this device"
              : import.meta.env.DEV
                ? "Local development · offline cache enabled in production"
                : "Preparing offline cache · inputs stay on this device"}
          </>
        )}
      </span>
      <button type="button" className="text-button" onClick={onReset}>
        <RotateCcw size={14} />
        Reset draft to demo
      </button>
    </footer>
  );
}

type WorkspaceFooterProps = {
  onReset: () => void;
  setNotice: (message: string) => void;
};
