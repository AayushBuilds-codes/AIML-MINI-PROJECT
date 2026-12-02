export type UserProfile = {
  user_id: number;
  email: string;
  name: string;
  avatar_url?: string | null;
  auth_provider: "local" | "google" | "demo" | "firebase";
  role: string;
  cloud_tier: string;
  has_recovery_key?: boolean;
  preferences_json?: string;
  created_at?: string | null;
  last_login_at?: string | null;
};

export type FirebaseWebConfig = {
  apiKey: string;
  authDomain?: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  measurementId?: string;
};

export type AuthConfig = {
  google_oauth_enabled: boolean;
  google_client_id: string | null;
  firebase_enabled?: boolean;
  firebase_project_id?: string | null;
  firebase_config?: FirebaseWebConfig | null;
  email_otp_enabled?: boolean;
  storage_info: {
    environment: string;
    db_provider: string;
    cloud_db_configured: boolean;
    cloud_db_source?: string | null;
    cloud_db_error?: string | null;
    is_vercel?: boolean;
  };
};

export type WorkspaceSummary = {
  prioritized_findings: number;
  repositories_count: number;
  total_signals: number;
  duplicates_grouped: number;
  patches_ready: number;
  waiting_for_review: number;
  approved_count: number;
  security_score: number;
};

export type WorkspaceRepository = {
  scan_id: number;
  filename: string;
  language: string;
  alerts_count: number;
  fixed_count: number;
  security_score: number;
  updated_at?: string | null;
};

export type WorkspaceFinding = {
  alert_id: number;
  scan_id: number;
  finding_code: string;
  scanner: string;
  rule_id: string;
  cwe: string;
  repository: string;
  file_path: string;
  language: string;
  line: number;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | string;
  confidence: string;
  description: string | null;
  code_snippet?: string | null;
  priority_score: number;
  duplicate_count?: number;
  duplicates_count?: number;
  is_duplicate?: boolean;
  cluster_status?: string;
  rationale?: string | null;
  created_at?: string | null;
  patch: PatchResult | null;
};

export type WorkspaceOverviewResponse = {
  status: string;
  summary: WorkspaceSummary;
  repositories: WorkspaceRepository[];
  findings: WorkspaceFinding[];
};

export type PatchResult = {
  patch_id: number;
  diff: string;
  status: string;
  generation_method?: string;
  explanation?: string | null;
  lint_result?: string | null;
};

export type QueueItem = {
  alert_id: number;
  scanner: string;
  rule_id: string;
  cwe: string;
  line: number;
  start_line?: number;
  end_line?: number;
  language: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | string;
  confidence: string;
  priority_score: number;
  description: string | null;
  code_snippet: string | null;
  rationale: string | null;
  cluster_status: string;
  patch: PatchResult | null;
};

export type ScanSummary = {
  scan_id: number;
  filename: string;
  language: string;
  file_hash?: string;
  line_count: number;
  byte_size: number;
  security_score: number;
  alerts_count: number;
  fixed_count: number;
  scanner_used: string;
  cache_hit: boolean;
  cloud_offloaded: boolean;
  cloud_artifact_key?: string | null;
  status?: string;
  created_at?: string | null;
};

export type FileComparison = {
  scan_id?: number;
  filename: string;
  original_code: string;
  fixed_code: string;
  language?: string;
};

export type AuditLogItem = {
  log_id: number;
  scan_id: number | null;
  action: string;
  category: string;
  details: string | null;
  created_at: string | null;
};

export type SampleFile = {
  filename: string;
  title: string;
  language: string;
  line_count: number;
  code: string;
};

export type SystemCheckItem = {
  id: string;
  name: string;
  status: "pass" | "warn" | "fail";
  detail: string;
};

export type SystemCheckResponse = {
  status: string;
  latency_ms: number;
  checks: SystemCheckItem[];
};

export type AssistantMessageItem = {
  msg_id: number;
  role: "user" | "assistant";
  content: string;
  model_used?: string;
  created_at?: string | null;
};
