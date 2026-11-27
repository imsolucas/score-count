import { Suspense } from "react";
import { RemoteClient } from "./RemoteClient";

export default function RemotePage() {
  return (
    <Suspense>
      <RemoteClient />
    </Suspense>
  );
}
