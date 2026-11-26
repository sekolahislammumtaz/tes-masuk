import QuestionsManager from "@/components/admin/QuestionsManager";
import { LEVELS, type ExamLevel } from "@/lib/constants";

export const dynamic = "force-dynamic";

export default async function AdminQuestionsPage({
  searchParams,
}: {
  searchParams: Promise<{ level?: string }>;
}) {
  const sp = await searchParams;
  const initialLevel = LEVELS.includes(sp.level as ExamLevel)
    ? (sp.level as ExamLevel)
    : undefined;

  return <QuestionsManager initialLevel={initialLevel} />;
}
