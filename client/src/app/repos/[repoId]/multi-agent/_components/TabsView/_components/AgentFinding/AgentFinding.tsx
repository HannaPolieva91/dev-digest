"use client";

import React from "react";
import type { FindingRecord } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
import { useCreateEvalCase } from "@/lib/hooks/multi-agent";
import { useFindingAction } from "@/lib/hooks/reviews";

/** One finding with its own accept/dismiss and eval-case mutations. */
export function AgentFinding({
  finding,
  prId,
  repoFullName,
  headSha,
}: {
  finding: FindingRecord;
  prId: string;
  repoFullName?: string | null;
  headSha?: string | null;
}) {
  const action = useFindingAction();
  const evalCase = useCreateEvalCase();
  return (
    <FindingCard
      f={finding}
      repoFullName={repoFullName}
      headSha={headSha}
      pending={action.isPending}
      onAction={(a) => action.mutate({ findingId: finding.id, action: a, prId })}
      evalCase={{
        state: evalCase.isSuccess ? "saved" : evalCase.isPending ? "pending" : "idle",
        onCreate: () => evalCase.mutate(finding.id),
      }}
    />
  );
}
