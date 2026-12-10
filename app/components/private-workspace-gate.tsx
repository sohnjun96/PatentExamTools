import { cookies } from 'next/headers';
import { PROTECTED_BUREAU, type Bureau } from '@/app/lib/bureaus';
import { PRIVATE_WORKSPACE_COOKIE, verifyWorkspaceSession } from '@/app/lib/private-workspace';
import WorkspaceLoginForm from './workspace-login-form';

export default async function PrivateWorkspaceGate({ bureau, children }: { bureau?: Bureau; children: React.ReactNode }) {
  if (bureau === PROTECTED_BUREAU) {
    const token = (await cookies()).get(PRIVATE_WORKSPACE_COOKIE)?.value;
    if (!await verifyWorkspaceSession(token)) return <WorkspaceLoginForm />;
  }
  return children;
}
