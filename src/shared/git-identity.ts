// GitHub handles may include an enterprise-managed account suffix.
export const validGitLogin = (value: unknown): value is string =>
    typeof value === 'string' && value.length <= 39 && /^[a-zA-Z0-9]+(?:[-_][a-zA-Z0-9]+)*$/u.test(value);

// Avoid forwarding an accidentally pasted gateway key to GitHub.
export const validGitHubToken = (value: unknown): value is string =>
    typeof value === 'string' && /^(?:github_pat_|ghp_)[A-Za-z0-9_]{1,4000}$/u.test(value);
