"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import QRCode from "qrcode";
import { Check, Copy, ExternalLink, MonitorPlay } from "lucide-react";
import { Button, Panel } from "./ui";

/** Shows the audience display link with copy, open and QR code. */
export function DisplayLinkCard({ token, displays }: { token: string; displays?: number }) {
  // The address differs per deployment, so it is read in the browser.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const url = origin ? `${origin}/display/${token}` : "";
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!url) return;
    QRCode.toDataURL(url, { margin: 1, width: 320, color: { dark: "#090b0f", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [url]);

  return (
    <Panel>
      <div className="flex items-center gap-2 text-sm font-medium text-muted">
        <MonitorPlay size={16} /> Audience display
        {displays !== undefined && (
          <span className={`ml-auto flex items-center gap-1.5 text-xs ${displays > 0 ? "text-good" : "text-muted"}`}>
            <span className={`h-2 w-2 rounded-full ${displays > 0 ? "bg-good" : "bg-muted/50"}`} />
            {displays === 0 ? "No screen connected" : `${displays} screen${displays === 1 ? "" : "s"} connected`}
          </span>
        )}
      </div>
      <div className="mt-4 flex flex-col gap-5 sm:flex-row">
        <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-xl bg-white p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr && <img src={qr} alt="QR code for the audience display link" className="h-full w-full" />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="text-sm text-muted">Open this link on the TV or projector. It shows scores only and has no controls.</p>
          <code className="mt-3 block truncate rounded-lg border border-line bg-bg px-3 py-2.5 text-sm" data-testid="display-url">
            {url || "…"}
          </code>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={async () => {
                await navigator.clipboard.writeText(url).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy link"}
            </Button>
            <a
              href={url || "#"}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-panel-3 px-3 text-sm font-medium hover:bg-line"
            >
              <ExternalLink size={14} /> Open display
            </a>
          </div>
        </div>
      </div>
    </Panel>
  );
}
