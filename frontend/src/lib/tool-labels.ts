/** Friendly labels for tool timeline steps. */

export function toolStepLabel(tool: string, argsJson?: string): string {
  let args: Record<string, unknown> = {};
  if (argsJson) {
    try {
      const parsed = JSON.parse(argsJson);
      if (parsed && typeof parsed === 'object') args = parsed as Record<string, unknown>;
    } catch {
      /* ignore */
    }
  }

  const s = (k: string) => {
    const v = args[k];
    return typeof v === 'string' ? v : v != null ? String(v) : '';
  };

  switch (tool) {
    case 'github_open_repo':
      return s('repo') ? `Opened repo ${s('repo')}` : 'Opened GitHub repo';
    case 'github_list_repos':
      return 'Listed GitHub repos';
    case 'repo_context':
      return 'Mapped project layout';
    case 'file_read':
      return s('path') ? `Read ${shortPath(s('path'))}` : 'Read file';
    case 'file_write':
      return s('path') ? `Wrote ${shortPath(s('path'))}` : 'Wrote file';
    case 'apply_patch':
      return 'Applied patch';
    case 'verify_code_change':
      return 'Verified changes';
    case 'git_status':
      return 'Checked git status';
    case 'git_diff':
      return 'Reviewed diff';
    case 'git_commit':
      return s('message') ? `Committed: ${trim(s('message'), 40)}` : 'Created commit';
    case 'git_push':
      return 'Pushed to remote';
    case 'git_pull':
      return 'Pulled latest';
    case 'git_clone':
      return 'Cloned repository';
    case 'git_log':
      return 'Read commit history';
    case 'web_search':
      return s('query') ? `Searched: ${trim(s('query'), 40)}` : 'Searched the web';
    case 'image_generate':
      return 'Generated image';
    case 'code_interpreter':
      return 'Ran code';
    case 'think':
      return 'Thought it through';
    case 'memory_manage':
      return memoryLabel(s('action'));
    case 'calculator':
      return 'Calculated';
    default:
      return formatToolName(tool);
  }
}

function memoryLabel(action: string): string {
  switch (action) {
    case 'add':
      return 'Stored a durable memory';
    case 'remove':
      return 'Removed a memory';
    case 'update':
      return 'Updated a memory';
    case 'review':
      return 'Reviewed memories';
    case 'read':
      return 'Read memory file';
    default:
      return 'Updated memory';
  }
}

function shortPath(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/');
  if (parts.length <= 2) return p;
  return parts.slice(-2).join('/');
}

function trim(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function formatToolName(tool: string): string {
  return tool.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
