"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import QRCode from "qrcode";
import { Check, Copy, ExternalLink, Eye, EyeOff, MonitorPlay, Smartphone } from "lucide-react";
import { Button } from "./ui";

function useOrigin() {
  // The address differs per deployment, so it is read in the browser.
  return useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
}

function Qr({ url, label }: { url: string; label: string }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let active = true;
    QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: "#090b0f", light: "#ffffff" } })
      .then((d) => active && setQr(d))
      .catch(() => active && setQr(null));
    return () => {
      active = false;
    };
  }, [url]);
  return (
    <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-xl bg-white p-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr && <img src={qr} alt={label} className="h-full w-full" />}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

/** Opens the audience display in its own window, ready to drag onto the TV. */
export function openDisplayWindow(url: string) {
  window.open(url, "score-count-display", "popup=yes,width=1280,height=720");
}

/**
 * Everything needed to connect other screens: the audience display (QR, link,
 * pop-out window) and the phone remote control. The remote QR stays hidden
 * until asked for, because this screen is often mirrored to the projector and
 * anyone who scans it can change scores.
 */
export function ConnectPanel({
  displayToken,
  remoteToken,
  displays,
}: {
  displayToken: string;
  remoteToken: string;
  displays?: number;
}) {
  const origin = useOrigin();
  const [showRemote, setShowRemote] = useState(false);
  const displayUrl = origin ? `${origin}/display/${displayToken}` : "";
  const remoteUrl = origin ? `${origin}/remote/${remoteToken}` : "";

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section aria-label="Audience display">
        <h3 className="flex items-center gap-2 font-semibold">
          <MonitorPlay size={18} className="text-muted" /> Big screen
          {displays !== undefined && (
            <span className={`ml-auto flex items-center gap-1.5 text-xs font-normal ${displays > 0 ? "text-good" : "text-muted"}`}>
              <span className={`h-2 w-2 rounded-full ${displays > 0 ? "bg-good" : "bg-muted/50"}`} />
              {displays === 0 ? "No screen connected" : `${displays} screen${displays === 1 ? "" : "s"} connected`}
            </span>
          )}
        </h3>
        <p className="mt-1 text-sm text-muted">
          Shows the scores only. Scan the code with the TV&apos;s device, open the link there, or pop it out here.
        </p>
        <div className="mt-4 flex gap-4">
          <Qr url={displayUrl} label="QR code for the audience display" />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <code className="block truncate rounded-lg border border-line bg-bg px-3 py-2.5 text-sm" data-testid="display-url">
              {displayUrl || "…"}
            </code>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" disabled={!displayUrl} onClick={() => openDisplayWindow(displayUrl)}>
                <ExternalLink size={14} /> Open display window
              </Button>
              <CopyButton text={displayUrl} />
            </div>
          </div>
        </div>
      </section>

      <section aria-label="Remote control">
        <h3 className="flex items-center gap-2 font-semibold">
          <Smartphone size={18} className="text-muted" /> Phone remote
        </h3>
        <p className="mt-1 text-sm text-muted">
          Lets a helper add and deduct points from their phone, without the password. They cannot change teams, settings or history.
        </p>
        <div className="mt-4 flex gap-4">
          {showRemote ? (
            <Qr url={remoteUrl} label="QR code for the phone remote control" />
          ) : (
            <button
              type="button"
              className="flex h-40 w-40 shrink-0 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm text-muted hover:border-muted/60 hover:text-text"
              onClick={() => setShowRemote(true)}
            >
              <Eye size={22} /> Show QR code
            </button>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <code className="block truncate rounded-lg border border-line bg-bg px-3 py-2.5 text-sm" data-testid="remote-url">
              {showRemote ? remoteUrl || "…" : "Hidden until you show it"}
            </code>
            <div className="flex flex-wrap gap-2">
              {showRemote && <CopyButton text={remoteUrl} />}
              <Button size="sm" onClick={() => setShowRemote((s) => !s)}>
                {showRemote ? <EyeOff size={14} /> : <Eye size={14} />} {showRemote ? "Hide" : "Show link"}
              </Button>
            </div>
            <p className="text-xs text-muted">Anyone who scans this can change scores. Replace the link in Settings to cut everyone off.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
