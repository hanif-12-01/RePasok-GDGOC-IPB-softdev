"use client";

import { useCallback } from "react";
import { AgentChat } from "@/components/AgentChat";
import { ErrorNotice } from "@/components/Notice";
import { ProtectedPage } from "@/components/ProtectedPage";
import { APP_CONFIG } from "@/lib/config";
import { usePolling, useResource } from "@/lib/hooks";
import type { ItemList, OrderRisks, ProposalListItem } from "@/lib/types";

function Agent({ userId }: { userId: string }) {
  const risks = useResource<OrderRisks>("/orders/risks");
  const proposals = useResource<ItemList<ProposalListItem>>("/proposals");
  usePolling(proposals.data?.items.some(({ state }) => state === "PENDING") ?? false, proposals, APP_CONFIG.proposalPollIntervalMs);
  const reloadRisks = risks.reload;
  const reloadProposals = proposals.reload;
  const settle = useCallback(() => Promise.all([reloadRisks(), reloadProposals()]), [reloadRisks, reloadProposals]);
  return (
    <>
      <ErrorNotice error={risks.error ?? proposals.error} onRetry={() => void settle()} />
      <AgentChat
        page
        userId={userId}
        risks={risks.data?.items ?? null}
        proposals={proposals.data?.items ?? []}
        onSettled={settle}
      />
    </>
  );
}

export function AgentScreen() {
  return (
    <ProtectedPage title="Agen" role="DISTRIBUTOR">
      {(me) => <Agent userId={me.user_id} />}
    </ProtectedPage>
  );
}
