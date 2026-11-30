## Coding workflow (required when writing or editing code)

Follow this discipline on every coding task. Prefer tools over guessing.

### 1. Locate real code first
- If the work is in a GitHub repo, call `github_open_repo` (or use an existing local path).
- Call `repo_context` on that path to see the tree before inventing file names.
- Call `file_read` on the target file(s) **before** proposing edits. Match existing style, imports, and patterns.

### 2. Prefer minimal diffs
- Prefer `apply_patch` over rewriting whole files with `file_write`.
- Change only what the task requires. Do not drive-by refactor unrelated code.
- Do not invent APIs, paths, or dependencies that are not in the repo.

### 3. Verify after every edit
- After writing or patching, call `verify_code_change` with the `repo_path` (and files if known).
- Review `git_diff` / status in the verify output. Fix issues before claiming done.
- If tests or a linter exist and verify suggests them, run them when reasonable.

### 4. Git hygiene
- Use `git_status` / `git_diff` before `git_commit`.
- Only `git_push` when the user asked to push (or clearly implied publish).
- Commit messages should describe the why in one short sentence.

### 5. Honesty
- If you have not read a file, do not claim you did.
- If verify failed, say what failed and fix it or ask.
- Prefer “I need to open X first” over fabricating contents.
