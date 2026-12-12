"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { BriefCard } from "../BriefCard";
import { IntentCard } from "../IntentCard";
import { BlastRadiusCard } from "../BlastRadiusCard";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  prBody: string | null | undefined;
  repoId: string;
  prNumber: number;
}

export function OverviewTab({ prId, prBody, repoId, prNumber }: OverviewTabProps) {
  return (
    <>
      {prId && <BriefCard prId={prId} repoId={repoId} prNumber={prNumber} />}
      {prId && <IntentCard prId={prId} />}
      {prId && <BlastRadiusCard prId={prId} />}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
