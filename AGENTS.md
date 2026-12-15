# Agent Instructions

## Project Context
- **Language:** Python 3.11+ (Standard Library first; minimal external dependencies).
- **Style Guide:** Strict PEP 8 compliance with full Type Hinting.

## File & Directory Naming Conventions
Follow strict `snake_case` for all files and folders:

| File Type | Pattern / Convention | Example |
| :--- | :--- | :--- |
| **Modules / Scripts** | `snake_case.py` (noun or verb+noun) | `file_parser.py`, `generate_report.py` |
| **Packages / Folders** | `snake_case` (short, lowercase, no hyphens) | `core/`, `parsers/` |
| **Data / Config files** | `snake_case` + extension | `default_config.json`, `sample_data.csv` |
| **Tests** | `test_` prefix + module name | `test_file_parser.py` |

## Code Naming Conventions

### Variables & Functions
- **Variables:** Use `snake_case` (e.g., `raw_data = []`, `user_count = 0`).
- **Functions:** Use `snake_case` starting with a verb (e.g., `def parse_csv_file():`, `def calculate_total():`).
- **Boolean Variables & Functions:** Must use prefixes: `is_`, `has_`, `can_`, or `should_` (e.g., `is_valid`, `def has_duplicates():`).
- **Private Helpers:** Prefix internal functions and variables with a single underscore `_` (e.g., `def _clean_string():`).

### Classes, Dataclasses & Exceptions
- **Classes & Dataclasses:** Use `PascalCase`, singular nouns (e.g., `class DataProcessor:`, `class ReportItem:`).
- **Custom Exceptions:** Use `PascalCase` with an `Error` suffix (e.g., `class InvalidFormatError(Exception):`).

### Constants & Enums
- **Constants:** Use `UPPER_SNAKE_CASE` at the top of the module (e.g., `DEFAULT_TIMEOUT = 30`, `MAX_RETRIES = 3`).
- **Enums:** `PascalCase` for the class name, `UPPER_SNAKE_CASE` for members:
  ```python
  class FileType(Enum):
      CSV = "csv"
      JSON = "json"
  ```

### Type Aliases & Generics
- **Type Aliases:** Use `PascalCase` (e.g., `UserId = int`, `DataRow = dict[str, Any]`).
- **TypeVars:** Use `PascalCase` with `T` or `_T` (e.g., `T = TypeVar("T")` or `ItemT = TypeVar("ItemT")`).

## Anti-Patterns to Avoid
- **No Built-in Shadowing:** NEVER name variables `id`, `type`, `list`, `dict`, `file`, `input`, `str`, or `sum`. Use descriptive names like `file_path`, `user_id`, `raw_list`.
- **No Generic Files:** Do NOT create `utils.py`, `helpers.py`, or `misc.py`. Name modules after what they actually do (e.g., `string_cleaner.py`).
- **No Single-Letter Names:** Avoid `x`, `y`, `d`, `f` except for `i`, `j` in short loops or `e` in `except Exception as e:`.
- **No `camelCase`:** Never use `camelCase` for variables or functions, even if parsing external JSON data.

## Code Quality & Execution
- Use `pathlib.Path` instead of `os.path` for file paths (name variables `*_path`, e.g., `config_path`).
- Always include type hints for function arguments and return values.
- If `ruff` is installed, run `ruff check --fix . && ruff format .` before finishing.

## Testing Policy

Use the smallest test set that protects the frontend and station integration. Do
not add broad snapshot suites, a browser automation framework, or mutation
testing by default.

### Required for Pull Requests

- **TypeScript typecheck:** `npm run typecheck`
- **Unit tests:** Vitest tests for pure domain logic, formatters, parsers,
  validation, access mode, and state transitions.
- **Component tests:** Vue Test Utils tests for rendering, navigation, editor
  controls, confirmation dialogs, loading/error/empty states, and shared
  station session behavior.
- **Integration tests:** Vitest tests with mocked `fetch`/Android bridge for
  the station client, session lifecycle, route-to-session behavior, and
  browser/bridge error handling.
- **API contract tests:** mocked station HTTP responses that verify method,
  URL, Bearer authorization, allowlisted routes/actions, response envelopes,
  and secret redaction.
- **Production build:** `npm run build`
- **Android build:** run `android/build_apk.ps1` for Android-related changes,
  bridge changes, and releases.

Run frontend commands from `web/frontend`.

### Opt-In Testing

- The TPS simulator test in `tests/test_tps_simulator_e2e.ts` is opt-in. It
  requires `TPS_E2E_TOKEN` and a reachable simulator/station. It must not run
  as a required PR gate.
- Browser-level Playwright E2E is not required until the project adds an
  explicit browser test harness and stable fixture station. When added, cover
  only critical flows: authentication, session navigation, configuration
  editing, operation cancellation, and data/export behavior.
- System tests require real Field_Node hardware or a dedicated station testbed.
  Check mDNS, Android bridge, real instruments, network interruption, reload,
  and export/recovery behavior only in hardware or release validation.
- Mutation testing is not a required PR gate. Use it selectively for the
  station authorization allowlist, identifier validation, response parsing,
  and configuration PATCH generation; run it before releases or periodically,
  not for every commit.

### Test Boundaries

- Do not make live station commands, destructive station operations, or real
  instrument movements part of the default Vitest suite.
- Do not snapshot every Vue component.
- Add a test for a new behavior or regression only when it protects a distinct
  decision or failure mode.
