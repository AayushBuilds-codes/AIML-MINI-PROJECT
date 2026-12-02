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

export type WorkspaceFinding = {
  alert_id: number;
  scan_id: number;
  finding_code: string;
  scanner?: string;
  rule_id: string;
  cwe?: string;
  repository: string;
  file_path: string;
  language?: string;
  line: number;
  severity: string;
  confidence?: string;
  description?: string | null;
  code_snippet?: string | null;
  priority_score: number;
  rationale: string;
  cluster_status?: string;
  duplicates_count?: number;
  created_at?: string | null;
  patch?: PatchResult | null;
};

export type WorkspaceSummary = {
  prioritized_findings: number;
  total_signals: number;
  duplicates_grouped: number;
  patches_ready: number;
  waiting_for_review: number;
  approved_count: number;
  repositories_count: number;
};

export type WorkspaceRepository = {
  scan_id: number;
  filename: string;
  language: string;
  alerts_count: number;
  fixed_count: number;
  security_score: number;
  created_at?: string | null;
};

export type WorkspaceOverviewResponse = {
  status: string;
  summary: WorkspaceSummary;
  repositories: WorkspaceRepository[];
  findings: WorkspaceFinding[];
};

export type PatchResult = {
  patch_id: number;
  diff?: string;
  lint_result?: string;
  status?: string;
  final_status?: string;
  generation_method?: string;
  explanation?: string;
};

export type QueueItem = {
  alert_id: number;
  scan_id?: number;
  scanner?: string;
  rule_id: string;
  cwe?: string;
  file_path: string;
  line: number;
  severity: string;
  confidence?: string;
  description?: string | null;
  code_snippet?: string | null;
  priority_score: number;
  rationale: string;
  cluster_status?: string;
  patch?: PatchResult | null;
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

export type CacheKeyEntry = {
  key: string;
  namespace: string;
  size_bytes: number;
  hits: number;
  ttl_remaining: number;
};

export type CacheStats = {
  tier_mode: string;
  l1_entries: number;
  max_entries: number;
  memory_bytes: number;
  hits: number;
  misses: number;
  l2_hits: number;
  writes: number;
  evictions: number;
  hit_rate_pct: number;
  namespaces: Record<string, number>;
  recent_keys: CacheKeyEntry[];
};

export type CloudStats = {
  user_id: number;
  artifact_count: number;
  total_original_bytes: number;
  total_compressed_bytes: number;
  bytes_saved: number;
  compression_savings_pct: number;
  providers: string[];
  db_backend: string;
};

export type CloudArtifactItem = {
  artifact_id: number;
  scan_id: number | null;
  artifact_type: string;
  filename: string;
  storage_provider: string;
  cloud_key: string;
  original_bytes: number;
  compressed_bytes: number;
  checksum: string;
  created_at: string | null;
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

export type AssistantSource = {
  entry_id: number;
  title: string;
  source: string;
  category: string;
};

export type AssistantMessageItem = {
  msg_id: number;
  role: "user" | "assistant";
  content: string;
  sources?: AssistantSource[];
  feedback?: number | null;
  model_used?: string;
  created_at?: string | null;
};

export type KnowledgeEntryItem = {
  entry_id: number;
  user_id?: number | null;
  title: string;
  category: string;
  content: string;
  keywords?: string;
  source: string;
  hit_count: number;
  created_at?: string | null;
};

export type CustomSecurityRuleItem = {
  custom_rule_id: number;
  rule_name: string;
  cwe: string;
  severity: string;
  language: string;
  pattern: string;
  replacement_code: string;
  description?: string | null;
  hit_count: number;
  created_at?: string | null;
};

export type ModelTrainRulePayload = {
  rule_name: string;
  cwe: string;
  severity: string;
  language: string;
  pattern: string;
  replacement_code: string;
  description?: string;
};
