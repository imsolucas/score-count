import { Suspense } from "react";
import { OperatorShell } from "@/components/OperatorShell";
import { GameDetailView } from "./GameDetailView";

export default function GameDetailPage() {
  return (
    <Suspense>
      <OperatorShell>
        <GameDetailView />
      </OperatorShell>
    </Suspense>
  );
}
