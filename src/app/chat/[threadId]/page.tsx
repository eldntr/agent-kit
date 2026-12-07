import WorkspaceShell from '../../../client/shell/WorkspaceShell';

function decodeThreadId(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default async function ChatThreadPage({
  params,
}: {
  params: Promise<{ threadId: string }>;
}) {
  const { threadId } = await params;
  return <WorkspaceShell initialThreadId={decodeThreadId(threadId)} />;
}
