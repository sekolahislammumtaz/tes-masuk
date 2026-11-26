import ExamRunner from "@/components/exam/ExamRunner";
import { ensureExamReady } from "@/lib/student-session";

export const dynamic = "force-dynamic";

export default function ExamPage() {
  ensureExamReady();

  return <ExamRunner />;
}
