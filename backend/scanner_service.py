# backend/scanner_service.py
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    from engine_utils import detect_language, cache_memory
except ModuleNotFoundError:
    from backend.engine_utils import detect_language, cache_memory


SAST_PATTERNS: List[Dict[str, Any]] = [
    {
        "rule_id": "HARDCODED_CREDENTIAL",
        "cwe": "CWE-798",
        "severity": "HIGH",
        "confidence": "HIGH",
        "languages": None,
        "regex": re.compile(
            r"""(?i)(?:(?:self\.)?(?:[A-Za-z0-9_]*?(?:secret|api[_-]?key|password|passwd|pwd|token|auth_key|signing_key|db_pass)[A-Za-z0-9_]*)\s*[:=]\s*(?:os\.getenv\([^,]+,\s*)?['"][^'"]{4,}['"]|os\.getenv\(\s*['"][^'"]*(?:PASS|SECRET|KEY|TOKEN)[^'"]*['"]\s*,\s*['"][^'"]{4,}['"]\s*\))"""
        ),
        "description": "Hardcoded credential, API secret, or fallback password detected. Load secrets exclusively from environment variables without hardcoded defaults.",
    },
    {
        "rule_id": "SQL_INJECTION_FORMAT",
        "cwe": "CWE-89",
        "severity": "CRITICAL",
        "confidence": "HIGH",
        "languages": None,
        "regex": re.compile(
            r"""(?i)(?:f['"][^'"]*\b(SELECT|INSERT|UPDATE|DELETE|WITH)\b[^'"]*\{[^}]+\}|`[^`]*\b(SELECT|INSERT|UPDATE|DELETE|WITH)\b[^`]*\$\{[^}]+\}|['"][^'"]*\b(SELECT|INSERT|UPDATE|DELETE|WITH)\b[^'"]*['"]\s*(?:%\s*[A-Za-z_(]|(?:\+\s*[A-Za-z_(\[])|\.format\s*\(|\.replace\s*\())"""
        ),
        "description": "SQL injection via dynamic string formatting or concatenation. Use parameterized queries with bound parameters.",
    },
    {
        "rule_id": "COMMAND_INJECTION_EXEC",
        "cwe": "CWE-78",
        "severity": "CRITICAL",
        "confidence": "HIGH",
        "languages": None,
        "regex": re.compile(
            r"""(?i)(?:\b(?:os\.system|os\.popen|subprocess\.(?:run|Popen|call|check_output|check_call))\s*\(.*(?:shell\s*=\s*True|os\.system|f['"]|\+)|(?<!\.)\b(?:exec|execSync|spawnSync)\s*\()"""
        ),
        "description": "Unsafe OS command or dynamic code execution. Avoid os.system(), shell=True, and exec(); pass explicit argument arrays.",
    },
    {
        "rule_id": "CODE_INJECTION_EVAL",
        "cwe": "CWE-94",
        "severity": "HIGH",
        "confidence": "HIGH",
        "languages": {"python", "javascript", "typescript", "php", "ruby"},
        "regex": re.compile(r"""(?<!\.)\b(eval|new\s+Function)\s*\("""),
        "description": "Dynamic code execution via eval()/Function(). Replace with ast.literal_eval() or JSON.parse().",
    },
    {
        "rule_id": "REFLECTED_XSS_HTML",
        "cwe": "CWE-79",
        "severity": "HIGH",
        "confidence": "MEDIUM",
        "languages": {"javascript", "typescript", "python", "php", "html"},
        "regex": re.compile(r"""(?:innerHTML\s*=|dangerouslySetInnerHTML|f['"][^'"]*<[a-zA-Z][^>]*>[^'"]*\{[^}]+\}|<h1[^>]*>\s*\$\{)"""),
        "description": "Cross-Site Scripting (XSS) from unescaped user input rendered inside HTML. Escape with html.escape().",
    },
    {
        "rule_id": "PATH_TRAVERSAL_FS",
        "cwe": "CWE-22",
        "severity": "HIGH",
        "confidence": "HIGH",
        "languages": {"javascript", "typescript", "python", "java", "go", "php"},
        "regex": re.compile(r"""(?i)(?:(?:readFile|readFileSync|sendFile|open)\s*\([^)\n]*(?:\$\{|f['"]|\+|os\.path\.join|req\.|request\.|filename|file_path|report)|\.extractall\s*\()"""),
        "description": "Path Traversal or unsafe archive extraction. Enforce os.path.basename() containment or safe tar extraction filter.",
    },
    {
        "rule_id": "WEAK_HASH_CRYPTO",
        "cwe": "CWE-327",
        "severity": "MEDIUM",
        "confidence": "HIGH",
        "languages": None,
        "regex": re.compile(r"""(?i)(?:createHash\s*\(\s*['"](md5|sha1)['"]\)|hashlib\.(md5|sha1)\s*\()"""),
        "description": "Use of broken cryptographic hash (MD5/SHA-1). Migrate to SHA-256 or stronger.",
    },
    {
        "rule_id": "WEAK_PRNG_SECURITY",
        "cwe": "CWE-330",
        "severity": "HIGH",
        "confidence": "HIGH",
        "languages": {"python"},
        "regex": re.compile(r"""\brandom\.(randint|randrange|choice|random|getrandbits)\s*\("""),
        "description": "Predictable pseudo-random generator used where cryptographic randomness may be required. Use the secrets module.",
    },
    {
        "rule_id": "TIMING_UNSAFE_COMPARE",
        "cwe": "CWE-208",
        "severity": "MEDIUM",
        "confidence": "MEDIUM",
        "languages": {"python"},
        "regex": re.compile(r"""\b(?:[A-Za-z0-9_]*(?:sig|signature|hmac|digest|mac|expected_sig)[A-Za-z0-9_]*)\s*(?:==|!=)\s*[A-Za-z0-9_.]+"""),
        "description": "String comparison (== / !=) on cryptographic signatures leaks timing side channels. Use hmac.compare_digest().",
    },
    {
        "rule_id": "JWT_UNVERIFIED_DECODE",
        "cwe": "CWE-347",
        "severity": "CRITICAL",
        "confidence": "HIGH",
        "languages": {"python"},
        "regex": re.compile(r"""verify_signature\s*[:=]\s*False"""),
        "description": "JWT signature verification disabled. Set verify_signature to True.",
    },
    {
        "rule_id": "INSECURE_DESERIALIZATION",
        "cwe": "CWE-502",
        "severity": "CRITICAL",
        "confidence": "HIGH",
        "languages": {"python"},
        "regex": re.compile(r"""\b(?:pickle\.loads?|yaml\.load\s*\((?![^)]*SafeLoader)[^)]*\))"""),
        "description": "Insecure deserialization via pickle or yaml.load(). Use json.loads() or yaml.safe_load().",
    },
    {
        "rule_id": "XXE_UNSAFE_XML",
        "cwe": "CWE-611",
        "severity": "HIGH",
        "confidence": "HIGH",
        "languages": {"python"},
        "regex": re.compile(r"""\b(?:ET|ElementTree|minidom)\.fromstring\s*\("""),
        "description": "XML parser vulnerable to XXE / entity expansion. Reject DTD/ENTITY declarations before parsing.",
    },
    {
        "rule_id": "INSECURE_TEMPFILE_MKTEMP",
        "cwe": "CWE-377",
        "severity": "MEDIUM",
        "confidence": "HIGH",
        "languages": {"python"},
        "regex": re.compile(r"""\btempfile\.mktemp\s*\("""),
        "description": "Insecure tempfile.mktemp() race condition. Use tempfile.NamedTemporaryFile().",
    },
    {
        "rule_id": "ASSERT_SECURITY_CHECK",
        "cwe": "CWE-617",
        "severity": "MEDIUM",
        "confidence": "MEDIUM",
        "languages": {"python"},
        "regex": re.compile(r"""^\s*assert\s+.*(?:role|admin|auth|perm|token|owner|user)"""),
        "description": "Security enforcement via assert can be stripped under python -O. Raise PermissionError explicitly.",
    },
    {
        "rule_id": "MASS_ASSIGNMENT_SETATTR",
        "cwe": "CWE-915",
        "severity": "HIGH",
        "confidence": "MEDIUM",
        "languages": {"python"},
        "regex": re.compile(r"""\bsetattr\s*\([^,]+,\s*[A-Za-z_][A-Za-z0-9_]*\s*,"""),
        "description": "Unrestricted setattr() enables mass assignment of internal attributes. Enforce an attribute allowlist.",
    },
    {
        "rule_id": "BIND_ALL_INTERFACES",
        "cwe": "CWE-605",
        "severity": "LOW",
        "confidence": "HIGH",
        "languages": None,
        "regex": re.compile(r"""(?:host\s*[:=]\s*['"]0\.0\.0\.0['"]|['"]0\.0\.0\.0['"])"""),
        "description": "Service binds to all network interfaces (0.0.0.0). Restrict to 127.0.0.1 unless explicitly required.",
    },
    {
        "rule_id": "TLS_VERIFICATION_DISABLED",
        "cwe": "CWE-295",
        "severity": "MEDIUM",
        "confidence": "HIGH",
        "languages": None,
        "regex": re.compile(r"""(verify\s*=\s*False|rejectUnauthorized\s*:\s*false|InsecureSkipVerify\s*:\s*true)"""),
        "description": "TLS certificate verification is disabled, exposing traffic to MitM attacks.",
    },
]


def _severity(result, scanner):
    if scanner == "Bandit":
        return str(result.get("issue_severity", "MEDIUM")).upper()
    extra = result.get("extra") or {}
    metadata = extra.get("metadata") or {}
    severity = str(extra.get("severity") or metadata.get("severity") or "MEDIUM").upper()
    if severity not in {"LOW", "MEDIUM", "HIGH", "CRITICAL"}:
        return "MEDIUM"
    return severity


def _cwe(result, scanner):
    if scanner == "Bandit":
        issue_cwe = result.get("issue_cwe") or {}
        return f"CWE-{issue_cwe.get('id', 'Unknown')}"
    extra = result.get("extra") or {}
    metadata = extra.get("metadata") or {}
    cwes = metadata.get("cwe") or metadata.get("cwe-id") or []
    if isinstance(cwes, list) and cwes:
        first = str(cwes[0])
    elif cwes:
        first = str(cwes)
    else:
        first = "Unknown"
    return first if first.startswith("CWE-") else f"CWE-{first}"


def _built_in_sast_scan(
    text: str,
    language_id: str,
    custom_rules: Optional[List[Any]] = None,
) -> List[Dict[str, Any]]:
    findings: List[Dict[str, Any]] = []
    lines = text.splitlines()
    for idx, line_text in enumerate(lines, start=1):
        stripped = line_text.strip()
        if not stripped or stripped.startswith(("#", "//", "/*", "*")):
            continue
        for rule in SAST_PATTERNS:
            allowed_langs = rule["languages"]
            if allowed_langs is not None and language_id not in allowed_langs:
                continue
            if rule["regex"].search(line_text):
                findings.append({
                    "scanner": "AuraSAST",
                    "rule_id": rule["rule_id"],
                    "cwe": rule["cwe"],
                    "line": idx,
                    "raw_severity": rule["severity"],
                    "confidence": rule["confidence"],
                    "description": rule["description"],
                    "code_snippet": stripped[:240],
                })
        if custom_rules:
            for crule in custom_rules:
                c_lang = (getattr(crule, "language", None) or "all").strip().lower()
                if c_lang != "all" and c_lang != (language_id or "").lower():
                    continue
                c_pattern = getattr(crule, "pattern", "") or ""
                if not c_pattern:
                    continue
                matched = False
                try:
                    if re.search(c_pattern, line_text):
                        matched = True
                except re.error:
                    if c_pattern in line_text:
                        matched = True
                if matched:
                    findings.append({
                        "scanner": "TrainedModel",
                        "rule_id": getattr(crule, "rule_name", "CUSTOM_RULE"),
                        "cwe": getattr(crule, "cwe", "CWE-20") or "CWE-20",
                        "line": idx,
                        "raw_severity": (getattr(crule, "severity", "HIGH") or "HIGH").upper(),
                        "confidence": "HIGH",
                        "description": getattr(crule, "description", None) or f"Matched trained rule {getattr(crule, 'rule_name', 'CUSTOM_RULE')}",
                        "code_snippet": stripped[:240],
                    })
    return findings


def _find_executable(name: str) -> str | None:
    found = shutil.which(name)
    if found:
        return found
    for ext in (f"{name}.exe", name):
        candidate = Path(sys.executable).with_name(ext)
        if candidate.exists():
            return str(candidate)
    return None


def scan_bytes(
    content: bytes,
    original_filename: str = "",
    custom_rules: Optional[List[Any]] = None,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]], bool]:
    """
    Scans source bytes purely in memory using Hybrid SAST (Built-in AuraSAST + Trained Rules + optional Bandit/Semgrep).
    Never persists uploaded files to local disk.
    """
    language = detect_language(original_filename or "snippet.txt", content)
    language_id = language["language_id"]

    text = content.decode("utf-8", errors="ignore")
    lines = text.splitlines()
    alerts: List[Dict[str, Any]] = []
    seen_keys = set()

    def _add_alert(item: Dict[str, Any]):
        line_no = max(1, int(item.get("line") or 1))
        # One primary actionable alert per line prevents duplicate/conflicting patches
        if line_no in seen_keys:
            return
        seen_keys.add(line_no)
        if not item.get("code_snippet") and 0 < line_no <= len(lines):
            item["code_snippet"] = lines[line_no - 1].strip()[:240]
        alerts.append(item)

    # 1. Built-in AuraSAST fast multi-language pattern engine + user-trained dynamic rules
    for finding in _built_in_sast_scan(text, language_id, custom_rules=custom_rules):
        _add_alert(finding)

    # 2. Optional Bandit / Semgrep via ephemeral temp file (deleted immediately)
    bandit_executable = _find_executable("bandit") if language_id == "python" else None
    semgrep_executable = _find_executable("semgrep") if language_id != "python" else None
    if bandit_executable or semgrep_executable:
        suffix = Path(original_filename or "code.py").suffix or ".txt"
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                tmp.write(content)
                tmp_path = tmp.name
            if bandit_executable:
                result = subprocess.run([bandit_executable, "-r", tmp_path, "-f", "json"], capture_output=True, text=True, timeout=60)
                data = json.loads(result.stdout or '{"results": []}')
                for finding in data.get("results", []):
                    test_id = finding.get("test_id") or "Bandit-Finding"
                    # Skip noisy import-only rules (B401-B415) since call sites are scanned directly
                    if test_id.startswith("B4"):
                        continue
                    line_no = finding.get("line_number") or 1
                    _add_alert({
                        "scanner": "Bandit",
                        "rule_id": test_id,
                        "cwe": _cwe(finding, "Bandit"),
                        "line": line_no,
                        "raw_severity": _severity(finding, "Bandit"),
                        "confidence": str(finding.get("issue_confidence") or "MEDIUM").upper(),
                        "description": finding.get("issue_text") or "Bandit static analysis security finding.",
                        "code_snippet": (lines[line_no - 1].strip()[:240] if 0 < line_no <= len(lines) else ""),
                    })
            elif semgrep_executable:
                result = subprocess.run(
                    [semgrep_executable, "scan", "--config=auto", "--json", "--no-git-ignore", "--quiet", tmp_path],
                    capture_output=True, text=True, timeout=120,
                )
                data = json.loads(result.stdout or '{"results": []}')
                for finding in data.get("results", []):
                    start = finding.get("start") or {}
                    line_no = start.get("line") or 1
                    extra = finding.get("extra") or {}
                    _add_alert({
                        "scanner": "Semgrep",
                        "rule_id": finding.get("check_id") or "Semgrep-Finding",
                        "cwe": _cwe(finding, "Semgrep"),
                        "line": line_no,
                        "raw_severity": _severity(finding, "Semgrep"),
                        "confidence": str(extra.get("confidence") or "MEDIUM").upper(),
                        "description": extra.get("message") or "Semgrep rule violation.",
                        "code_snippet": (lines[line_no - 1].strip()[:240] if 0 < line_no <= len(lines) else ""),
                    })
        except Exception:
            pass
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except Exception:
                    pass

    alerts.sort(key=lambda a: a["line"])
    return language, alerts, False


def scan_file(
    file_path: str,
    original_filename: str = "",
    custom_rules: Optional[List[Any]] = None,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]], bool]:
    with open(file_path, "rb") as source:
        content = source.read()
    return scan_bytes(content, original_filename or file_path, custom_rules=custom_rules)
