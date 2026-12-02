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
