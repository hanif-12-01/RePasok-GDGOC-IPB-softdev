"use client";

import { useState } from "react";
import { ErrorNotice } from "@/components/Notice";
import { apiMutate } from "@/lib/api-client";
import { useAction } from "@/lib/hooks";
import type { ProposalSummary } from "@/lib/types";

/** Distributor menarik usulan yang sudah dikirim, selama belum disahkan. */
export function CancelProposal({
  proposal,
  reload,
  disabled = false,
}: {
  proposal: ProposalSummary;
  reload: () => Promise<boolean>;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const cancel = useAction(reload);

  function send() {
    void cancel.run("cancel", async () => {
      await apiMutate("POST", `/proposals/${encodeURIComponent(proposal.proposal_id)}/discard`, {
        revision: proposal.revision,
      });
      await reload();
    });
  }

  return (
    <div className="cancel-proposal">
      <ErrorNotice error={cancel.error} mutation />
      {asking ? (
        <div role="group" aria-label="Konfirmasi batalkan usulan">
          <p>Batalkan usulan ini? Kedua toko akan melihatnya dibatalkan, dan jadwal awal tetap berlaku.</p>
          <div className="actions">
            <button
              type="button"
              className="danger"
              autoFocus
              disabled={disabled || cancel.busy !== null}
              onClick={send}
            >
              {cancel.busy ? "Membatalkan…" : "Ya, batalkan"}
            </button>
            <button type="button" disabled={cancel.busy !== null} onClick={() => setAsking(false)}>
              Kembali
            </button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={disabled} onClick={() => setAsking(true)}>
          Batalkan usulan
        </button>
      )}
    </div>
  );
}
