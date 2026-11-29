/* /skills — Skills Lab: skill list on the left, empty detail on the right. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useSkills } from "@/lib/hooks/skills";
import { SkillsLayout } from "./_components/SkillsLayout";
import { SkillsSidebar, type AddMode } from "./_components/SkillsSidebar";
import { EmptyDetail } from "./_components/EmptyDetail";
import { skillHref } from "./helpers";

export default function SkillsPage() {
  const router = useRouter();
  const { data: skills } = useSkills();
  const [addMode, setAddMode] = React.useState<AddMode | null>(null);
  const open = (id: string) => router.push(skillHref(id));
  return (
    <SkillsLayout
      sidebar={<SkillsSidebar onSelect={open} onCreated={open} addMode={addMode} onAddMode={setAddMode} />}
    >
      {skills && (
        <EmptyDetail hasSkills={skills.length > 0} onCreate={() => setAddMode("create")} onImport={() => setAddMode("import")} />
      )}
    </SkillsLayout>
  );
}
