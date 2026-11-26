export interface SetupStep {
  label: string;
  url?: string;
  urlLabel?: string;
}

export interface ConnectorMeta {
  connector_id: string;
  display_name: string;
  auth_type: 'oauth' | 'local' | 'bridge' | 'filesystem' | 'token';
  category: 'communication' | 'documents' | 'pim' | 'other';
  icon: string;
  color: string;
  description: string;
  unitLabel?: string;
  steps?: SetupStep[];
  troubleshooting?: string[];
  inputFields?: Array<{
    name: string;
    placeholder: string;
    type?: 'text' | 'password' | 'number' | 'select';
    required?: boolean;
    defaultValue?: string;
    options?: Array<{ value: string; label: string }>;
  }>;
}

export interface OAuthSetupInfo {
  provider: string;
  setup_url: string;
  setup_hint: string;
  has_credentials: boolean;
}

export interface ConnectorInfo {
  connector_id: string;
  display_name: string;
  auth_type: "oauth" | "local" | "bridge" | "filesystem" | "token";
  connected: boolean;
  auth_url?: string;
  mcp_tools?: string[];
  chunks?: number;
  oauth_setup?: OAuthSetupInfo | null;
}

export interface SyncStatus {
  state: "idle" | "syncing" | "stopping" | "paused" | "error";
  items_synced: number;
  items_total: number;
  new_items_synced?: number | null;
  oldest_item_date?: string | null;
  last_sync: string | null;
  error: string | null;
}

export interface ConnectRequest {
  path?: string;
  token?: string;
  code?: string;
  email?: string;
  password?: string;
  config?: Record<string, unknown>;
  host?: string;
  port?: number;
  security?: 'tls' | 'starttls';
}

export interface ConnectResponse {
  connector_id: string;
  connected: boolean;
  status: "connected" | "pending" | "oauth_required" | "disconnected";
  oauth_start?: string;
  sync_status?: string | null;
}

export type WizardStep = "pick" | "connect" | "ingest" | "ready";

export type SourceCard = ConnectorMeta;

export type ConnectorCategory = ConnectorMeta['category'];

export const SOURCE_CATALOG: ConnectorMeta[] = [
  {
    connector_id: 'upload',
    display_name: 'Upload / Paste',
    auth_type: 'filesystem',
    category: 'other',
    icon: 'FileUp',
    color: 'text-blue-400',
    description: 'Paste text or upload documents',
    unitLabel: 'documents',
    steps: [
      { label: 'Paste text or upload files (.txt, .md, .pdf, .docx, .csv) to add them to your knowledge base.' },
    ],
    inputFields: [],
  },
  {
    connector_id: 'gmail_imap',
    display_name: 'Gmail',
    auth_type: 'oauth',
    category: 'communication',
    icon: 'Mail',
    color: 'text-red-400',
    description: 'Email messages and threads',
    unitLabel: 'emails',
    steps: [
      {
        label: 'Make sure 2-Step Verification is enabled, then generate a 16-character App Password (Mail / Other / "OpenJarvis"). Paste it below — spaces are fine, and use the app password, not your regular Gmail password.',
        url: 'https://myaccount.google.com/apppasswords',
        urlLabel: 'How to get an app password →',
      },
    ],
    inputFields: [
      { name: 'email', placeholder: 'you@gmail.com', type: 'text' },
      { name: 'password', placeholder: 'App password (xxxx xxxx xxxx xxxx)', type: 'password' },
    ],
  },
  {
    connector_id: 'slack',
    display_name: 'Slack',
    auth_type: 'oauth',
    category: 'communication',
    icon: 'Hash',
    color: 'text-purple-400',
    description: 'Messages from channels and DMs',
    unitLabel: 'messages',
    steps: [
      {
        label: 'Create a Slack app and install it with a User OAuth Token (xoxp-...).',
        url: 'https://api.slack.com/apps',
        urlLabel: 'Open Slack Apps',
      },
    ],
    inputFields: [
      { name: 'token', placeholder: 'xoxp-...', type: 'password' },
    ],
  },
  {
    connector_id: 'notion',
    display_name: 'Notion',
    auth_type: 'oauth',
    category: 'documents',
    icon: 'FileText',
    color: 'text-gray-300',
    description: 'Pages and databases',
    unitLabel: 'pages',
    steps: [
      {
        label: 'Create an internal integration and share pages with it.',
        url: 'https://www.notion.so/profile/integrations',
        urlLabel: 'Open Notion Integrations',
      },
    ],
    inputFields: [
      { name: 'token', placeholder: 'ntn_...', type: 'password' },
    ],
  },
  {
    connector_id: 'obsidian',
    display_name: 'Obsidian',
    auth_type: 'filesystem',
    category: 'documents',
    icon: 'FolderOpen',
    color: 'text-purple-300',
    description: 'Markdown vault',
    unitLabel: 'notes',
    steps: [{ label: 'Paste the full path to your Obsidian vault folder.' }],
    inputFields: [
      { name: 'path', placeholder: '/Users/you/Documents/MyVault', type: 'text' },
    ],
  },
  {
    connector_id: 'gdrive',
    display_name: 'Google Drive',
    auth_type: 'oauth',
    category: 'documents',
    icon: 'FolderOpen',
    color: 'text-blue-400',
    description: 'Docs, Sheets, and files',
    unitLabel: 'files',
    steps: [{ label: 'Create OAuth client credentials in Google Cloud and paste Client ID / Secret.' }],
    inputFields: [
      { name: 'email', placeholder: 'Client ID', type: 'text' },
      { name: 'password', placeholder: 'Client Secret', type: 'password' },
    ],
  },
  {
    connector_id: 'github',
    display_name: 'GitHub',
    auth_type: 'token',
    category: 'other',
    icon: 'Code',
    color: 'text-gray-200',
    description: 'Notifications, assigned issues, and your open pull requests',
    unitLabel: 'items',
    steps: [
      {
        label: 'Create a Personal Access Token on GitHub. Classic: repo + notifications scopes. Fine-grained: repository access plus Issues and Pull requests read.',
        url: 'https://github.com/settings/tokens',
        urlLabel: 'Create a token →',
      },
      {
        label: 'Paste the token below and connect. Jarvis will index notifications, issues assigned to you, and open PRs you authored.',
      },
    ],
    inputFields: [
      { name: 'token', placeholder: 'ghp_... or github_pat_...', type: 'password' },
    ],
  },
  {
    connector_id: 'metatrader5',
    display_name: 'MetaTrader 5',
    auth_type: 'local',
    category: 'other',
    icon: 'Activity',
    color: 'text-emerald-400',
    description: 'Account, open positions, and recent deals from a local MT5 terminal (Windows)',
    unitLabel: 'items',
    steps: [
      {
        label: 'Install and open MetaTrader 5 on this Windows PC, and log in to your trading account.',
      },
      {
        label: 'Install the MetaTrader5 Python package into the Jarvis environment (Windows only): uv pip install MetaTrader5',
      },
      {
        label: 'Optional: paste the full path to terminal64.exe if MT5 is not in the default location. Leave blank to use the default install, then click Connect.',
      },
    ],
    troubleshooting: [
      'MetaTrader5 only works on Windows with the terminal running.',
      'If initialize fails, open MT5 first, then reconnect.',
    ],
    inputFields: [
      {
        name: 'path',
        placeholder: 'C:\\Program Files\\MetaTrader 5\\terminal64.exe (optional)',
        type: 'text',
        required: false,
      },
    ],
  },
];
