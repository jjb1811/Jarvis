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
    troubleshooting: [
      "Don't see App Passwords? Make sure 2-Step Verification is enabled first.",
      "Google Workspace user? Your admin may need to enable App Passwords for your organization.",
    ],
    inputFields: [
      { name: 'email', placeholder: 'you@gmail.com', type: 'text' },
      { name: 'password', placeholder: 'App password (xxxx xxxx xxxx xxxx)', type: 'password' },
    ],
  },
  {
    connector_id: 'imap',
    display_name: 'Email (IMAP)',
    auth_type: 'oauth',
    category: 'communication',
    icon: 'Mail',
    color: 'text-amber-400',
    description: 'Any IMAP mailbox',
    unitLabel: 'emails',
    steps: [
      {
        label: 'Generate an app password with your email provider (IMAP must be enabled), then enter your email address and app password.',
      },
    ],
    inputFields: [
      { name: 'email', placeholder: 'you@example.com', type: 'text' },
      { name: 'password', placeholder: 'App password', type: 'password' },
      { name: 'host', placeholder: 'IMAP host (optional; auto-detected)', type: 'text', required: false },
      { name: 'port', placeholder: 'Port (optional; 993 or 143)', type: 'number', required: false },
      {
        name: 'security',
        placeholder: 'Connection security',
        type: 'select',
        defaultValue: 'tls',
        options: [
          { value: 'tls', label: 'TLS (usually port 993)' },
          { value: 'starttls', label: 'STARTTLS (usually port 143)' },
        ],
      },
    ],
  },
  {
    connector_id: 'slack',
    display_name: 'Slack',
    auth_type: 'oauth',
    category: 'communication',
    icon: 'Hash',
    color: 'text-purple-400',
    description: 'Read messages from channels, private channels, DMs, and group DMs',
    unitLabel: 'messages',
    steps: [
      {
        label: 'Create a Slack app, add User Token Scopes, install to workspace, and paste the User OAuth Token (xoxp-...).',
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
        label: 'Create an internal integration, copy the secret, and share your pages with the integration.',
        url: 'https://www.notion.so/profile/integrations',
        urlLabel: 'Open Notion Integrations',
      },
    ],
    inputFields: [
      { name: 'token', placeholder: 'ntn_...', type: 'password' },
    ],
  },
  {
    connector_id: 'granola',
    display_name: 'Granola',
    auth_type: 'oauth',
    category: 'documents',
    icon: 'Mic',
    color: 'text-amber-400',
    description: 'AI meeting notes',
    unitLabel: 'meeting notes',
    steps: [
      { label: 'Open Granola → Settings → API → Generate API Key, then paste it below.' },
    ],
    inputFields: [
      { name: 'token', placeholder: 'grn_...', type: 'password' },
    ],
  },
  {
    connector_id: 'imessage',
    display_name: 'iMessage',
    auth_type: 'local',
    category: 'communication',
    icon: 'MessageSquare',
    color: 'text-green-400',
    description: 'macOS Messages history',
    unitLabel: 'messages',
    steps: [
      {
        label: 'On macOS, grant Full Disk Access to Terminal (or OpenJarvis). iMessage is detected automatically.',
      },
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
    steps: [
      { label: 'Paste the full path to your Obsidian vault folder.' },
    ],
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
    steps: [
      {
        label: 'Create OAuth client credentials in Google Cloud, enable Drive API, and paste Client ID / Secret.',
        url: 'https://console.cloud.google.com/apis/library/drive.googleapis.com',
        urlLabel: 'Enable Drive API',
      },
    ],
    inputFields: [
      { name: 'email', placeholder: 'Client ID', type: 'text' },
      { name: 'password', placeholder: 'Client Secret', type: 'password' },
    ],
  },
  {
    connector_id: 'gcalendar',
    display_name: 'Google Calendar',
    auth_type: 'oauth',
    category: 'pim',
    icon: 'Calendar',
    color: 'text-blue-400',
    description: 'Events and meetings',
    unitLabel: 'events',
    steps: [
      {
        label: 'Enable Google Calendar API and create OAuth client credentials, then paste Client ID / Secret.',
        url: 'https://console.cloud.google.com/apis/library/calendar-json.googleapis.com',
        urlLabel: 'Enable Calendar API',
      },
    ],
    inputFields: [
      { name: 'email', placeholder: 'Client ID', type: 'text' },
      { name: 'password', placeholder: 'Client Secret', type: 'password' },
    ],
  },
  {
    connector_id: 'gcontacts',
    display_name: 'Google Contacts',
    auth_type: 'oauth',
    category: 'pim',
    icon: 'Users',
    color: 'text-blue-400',
    description: 'People and contact info',
    unitLabel: 'contacts',
    steps: [
      {
        label: 'Enable People API and create OAuth client credentials, then paste Client ID / Secret.',
        url: 'https://console.cloud.google.com/apis/library/people.googleapis.com',
        urlLabel: 'Enable People API',
      },
    ],
    inputFields: [
      { name: 'email', placeholder: 'Client ID', type: 'text' },
      { name: 'password', placeholder: 'Client Secret', type: 'password' },
    ],
  },
  {
    connector_id: 'apple_notes',
    display_name: 'Apple Notes',
    auth_type: 'local',
    category: 'documents',
    icon: 'FileText',
    color: 'text-yellow-400',
    description: 'macOS Notes app',
    unitLabel: 'notes',
    steps: [
      { label: 'On macOS, grant Full Disk Access to Terminal (or OpenJarvis). Apple Notes is detected automatically.' },
    ],
  },
  {
    connector_id: 'apple_contacts',
    display_name: 'Apple Contacts',
    auth_type: 'local',
    category: 'pim',
    icon: 'Users',
    color: 'text-orange-400',
    description: 'macOS Contacts app',
    unitLabel: 'contacts',
    steps: [
      { label: 'On macOS, grant Full Disk Access to Terminal (or OpenJarvis). Apple Contacts is detected automatically.' },
    ],
  },
  {
    connector_id: 'outlook',
    display_name: 'Outlook',
    auth_type: 'oauth',
    category: 'communication',
    icon: 'Mail',
    color: 'text-blue-400',
    description: 'Microsoft email',
    unitLabel: 'emails',
    steps: [
      {
        label: 'Use an app password or OAuth credentials for your Microsoft account.',
        url: 'https://account.microsoft.com/security',
        urlLabel: 'Microsoft Security',
      },
    ],
    inputFields: [
      { name: 'email', placeholder: 'you@outlook.com', type: 'text' },
      { name: 'password', placeholder: 'App password', type: 'password' },
    ],
  },
  {
    connector_id: 'dropbox',
    display_name: 'Dropbox',
    auth_type: 'oauth',
    category: 'documents',
    icon: 'FolderOpen',
    color: 'text-blue-300',
    description: 'Files and folders',
    unitLabel: 'files',
    steps: [
      {
        label: 'Create a Dropbox app, generate an access token, and paste it below.',
        url: 'https://www.dropbox.com/developers/apps',
        urlLabel: 'Dropbox App Console',
      },
    ],
    inputFields: [
      { name: 'token', placeholder: 'Dropbox access token', type: 'password' },
    ],
  },
  {
    connector_id: 'whatsapp',
    display_name: 'WhatsApp',
    auth_type: 'oauth',
    category: 'communication',
    icon: 'MessageSquare',
    color: 'text-green-500',
    description: 'WhatsApp Business messages',
    unitLabel: 'messages',
    steps: [
      {
        label: 'Paste Phone Number ID and Access Token separated by a colon (e.g. 123456789:EAABx...).',
      },
    ],
    inputFields: [
      { name: 'token', placeholder: 'Phone Number ID:Access Token', type: 'password' },
    ],
  },
  {
    connector_id: 'github',
    display_name: 'GitHub',
    auth_type: 'oauth',
    category: 'other',
    icon: 'Code',
    color: 'text-gray-200',
    description: 'Notifications, assigned issues, and your open pull requests',
    unitLabel: 'items',
    steps: [
      {
        label: 'Create a Personal Access Token on GitHub (classic: repo + notifications; fine-grained: Issues + Pull requests read).',
        url: 'https://github.com/settings/tokens',
        urlLabel: 'Create a token →',
      },
      {
        label: 'Paste the token below and connect.',
      },
    ],
    inputFields: [
      { name: 'token', placeholder: 'ghp_... or github_pat_...', type: 'password' },
    ],
  },
  {
    connector_id: 'metatrader5',
    display_name: 'MetaTrader 5',
    auth_type: 'oauth',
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
        label: 'Install the package: uv pip install MetaTrader5',
      },
      {
        label: 'Optional: paste the full path to terminal64.exe. Leave blank for the default install, then Connect.',
      },
    ],
    troubleshooting: [
      'Windows only — requires a running MT5 terminal.',
      'If connect fails, open MT5 first, then try again.',
    ],
    inputFields: [
      {
        name: 'token',
        placeholder: 'C:\\Program Files\\MetaTrader 5\\terminal64.exe (optional — leave blank for default)',
        type: 'text',
        required: false,
      },
    ],
  },
];
