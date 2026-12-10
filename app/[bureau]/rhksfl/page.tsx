import { notFound } from 'next/navigation';
import EvaluationWorkspace from '@/app/evaluation/workspace';
import { parseBureauRoute, PROTECTED_BUREAU } from '@/app/lib/bureaus';
import PrivateWorkspaceGate from '@/app/components/private-workspace-gate';

type Props = { params: Promise<{ bureau: string }> };
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Props) {
  const bureau = parseBureauRoute((await params).bureau);
  return { title: bureau ? `${bureau} 계정·AI 운영 관리 | AI 선행기술 검색 포털` : '심사국 확인 | AI 선행기술 검색 포털',
    robots: bureau === PROTECTED_BUREAU ? { index: false, follow: false } : undefined };
}

export default async function BureauAdminPage({ params }: Props) {
  const bureau = parseBureauRoute((await params).bureau);
  if (!bureau) notFound();
  return <PrivateWorkspaceGate bureau={bureau}><EvaluationWorkspace bureau={bureau} admin /></PrivateWorkspaceGate>;
}
