#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const TOKEN = process.env.GITHUB_PERSONAL_ACCESS_TOKEN || process.env.GITHUB_TOKEN;
if (!TOKEN) {
  console.error(
    "Missing token: set GITHUB_PERSONAL_ACCESS_TOKEN (or GITHUB_TOKEN) in the env for this MCP server."
  );
  process.exit(1);
}

const API = "https://api.github.com";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gh(path, options = {}) {
  // Bulk uploads trip GitHub's secondary rate limit, which is advisory rather
  // than fatal: honour Retry-After (or back off) and try again a few times.
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(`${API}${path}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "github-mcp-lite",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...options.headers,
        },
      });
    } catch (err) {
      // A dropped connection mid-upload would otherwise abandon every file
      // already sent, so treat transport errors as retryable like a 5xx.
      if (attempt < 5) {
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      throw new Error(`GitHub API ${options.method || "GET"} ${path} failed: ${err.message}`);
    }
    const text = await res.text();
    const body = text ? JSON.parse(text) : null;
    if (res.ok) return body;

    const throttled =
      res.status === 429 ||
      (res.status === 403 && /secondary rate limit|rate limit exceeded/i.test(body?.message || ""));
    if (throttled && attempt < 5) {
      const retryAfter = Number(res.headers.get("retry-after"));
      await sleep(retryAfter ? retryAfter * 1000 : 5000 * 2 ** attempt);
      continue;
    }
    throw new Error(`GitHub API ${options.method || "GET"} ${path} failed: ${res.status} ${JSON.stringify(body)}`);
  }
}

function textResult(obj) {
  return { content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }] };
}

const server = new McpServer({ name: "github-mcp-lite", version: "1.0.0" });

server.registerTool(
  "get_authenticated_user",
  {
    title: "Get authenticated user",
    description: "Return the GitHub login/profile for the account owning the configured token.",
    inputSchema: {},
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  },
  async () => {
    const me = await gh("/user");
    return textResult({ login: me.login, html_url: me.html_url, name: me.name });
  }
);

server.registerTool(
  "create_repository",
  {
    title: "Create repository",
    description:
      "Create a new GitHub repository owned by the authenticated user. Initializes with a README so a default branch exists immediately (required before commit_files can be used).",
    inputSchema: {
      name: z.string().describe("Repository name"),
      description: z.string().optional(),
      private: z.boolean().optional().default(false),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  async ({ name, description, private: isPrivate }) => {
    const repo = await gh("/user/repos", {
      method: "POST",
      body: JSON.stringify({ name, description, private: !!isPrivate, auto_init: true }),
    });
    return textResult({
      full_name: repo.full_name,
      html_url: repo.html_url,
      clone_url: repo.clone_url,
      default_branch: repo.default_branch,
    });
  }
);

server.registerTool(
  "commit_files",
  {
    title: "Commit files",
    description:
      "Create or update one or more text files in a single commit (e.g. README.md, source files). " +
      "Repo must already have a default branch (create_repository with auto_init handles this).",
    inputSchema: {
      owner: z.string(),
      repo: z.string(),
      branch: z.string().optional().describe("Defaults to the repo's default branch"),
      message: z.string().describe("Commit message"),
      files: z
        .array(z.object({ path: z.string(), content: z.string() }))
        .min(1)
        .describe("Files to write, UTF-8 text content, e.g. [{path: 'README.md', content: '# Title'}]"),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  async ({ owner, repo, branch, message, files }) => {
    if (!branch) {
      const repoInfo = await gh(`/repos/${owner}/${repo}`);
      branch = repoInfo.default_branch;
    }

    const ref = await gh(`/repos/${owner}/${repo}/git/ref/heads/${branch}`);
    const baseCommitSha = ref.object.sha;
    const baseCommit = await gh(`/repos/${owner}/${repo}/git/commits/${baseCommitSha}`);
    const baseTreeSha = baseCommit.tree.sha;

    const treeEntries = [];
    for (const file of files) {
      const blob = await gh(`/repos/${owner}/${repo}/git/blobs`, {
        method: "POST",
        body: JSON.stringify({ content: Buffer.from(file.content, "utf-8").toString("base64"), encoding: "base64" }),
      });
      treeEntries.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
    }

    const newTree = await gh(`/repos/${owner}/${repo}/git/trees`, {
      method: "POST",
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
    });

    const newCommit = await gh(`/repos/${owner}/${repo}/git/commits`, {
      method: "POST",
      body: JSON.stringify({ message, tree: newTree.sha, parents: [baseCommitSha] }),
    });

    await gh(`/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
      method: "PATCH",
      body: JSON.stringify({ sha: newCommit.sha }),
    });

    return textResult({
      commit_sha: newCommit.sha,
      html_url: `https://github.com/${owner}/${repo}/commit/${newCommit.sha}`,
      files_changed: files.map((f) => f.path),
    });
  }
);

// Lists files under `dir`. Inside a git work tree we defer to git so .gitignore
// is honoured for free; otherwise fall back to a walk with the usual junk pruned.
function listFiles(dir) {
  try {
    const out = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
      cwd: dir,
      encoding: "utf-8",
      maxBuffer: 64 * 1024 * 1024,
    });
    return out.split("\n").filter(Boolean);
  } catch {
    const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", "coverage"]);
    const walk = (rel) =>
      fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => {
        if (SKIP.has(e.name)) return [];
        const child = rel ? `${rel}/${e.name}` : e.name;
        return e.isDirectory() ? walk(child) : [child];
      });
    return walk("");
  }
}

server.registerTool(
  "commit_directory",
  {
    title: "Commit a local directory",
    description:
      "Upload an entire local directory to a repository in one commit. Handles binary files and " +
      "respects .gitignore when the directory is a git work tree. Use this instead of commit_files " +
      "when pushing a whole project rather than a handful of files.",
    inputSchema: {
      owner: z.string(),
      repo: z.string(),
      directory: z.string().describe("Absolute path to the local directory to upload"),
      branch: z.string().optional().describe("Defaults to the repo's default branch"),
      message: z.string().describe("Commit message"),
      exclude: z
        .array(z.string())
        .optional()
        .describe("Extra path substrings to skip, e.g. ['.env', 'secrets/']"),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  async ({ owner, repo, directory, branch, message, exclude }) => {
    if (!branch) branch = (await gh(`/repos/${owner}/${repo}`)).default_branch;

    const skipped = [];
    const files = listFiles(directory).filter((f) => {
      if (exclude?.some((x) => f.includes(x))) {
        skipped.push(f);
        return false;
      }
      return true;
    });
    if (!files.length) throw new Error(`No files found under ${directory}`);

    const ref = await gh(`/repos/${owner}/${repo}/git/ref/heads/${branch}`);
    const baseCommitSha = ref.object.sha;
    const baseCommit = await gh(`/repos/${owner}/${repo}/git/commits/${baseCommitSha}`);

    // The tree API creates blobs from inline `content`, so text files need no
    // separate request each. Only binaries must go through /git/blobs, which
    // keeps a few-hundred-file repo to a handful of round trips instead of one
    // per file — the difference between surviving a flaky link and not.
    const treeEntries = [];
    for (const rel of files) {
      const abs = path.join(directory, rel);
      // git ls-files reports index entries, which can include files already
      // deleted from the work tree — skip anything not actually on disk.
      const stat = fs.existsSync(abs) ? fs.lstatSync(abs) : null;
      if (!stat || !stat.isFile()) continue;
      const buf = fs.readFileSync(abs);
      // Windows reports no exec bit on anything, so a shell script uploaded
      // from there would arrive unexecutable; treat .sh as executable too.
      const executable = stat.mode & 0o111 || /\.sh$/.test(rel);
      const entry = {
        path: rel.split(path.sep).join("/"),
        mode: executable ? "100755" : "100644",
        type: "blob",
      };
      if (buf.includes(0)) {
        const blob = await gh(`/repos/${owner}/${repo}/git/blobs`, {
          method: "POST",
          body: JSON.stringify({ content: buf.toString("base64"), encoding: "base64" }),
        });
        entry.sha = blob.sha;
      } else {
        entry.content = buf.toString("utf-8");
      }
      treeEntries.push(entry);
    }

    // Inline content makes a single tree request potentially huge, so build the
    // tree in chunks, each chained onto the previous one's sha.
    const MAX_CHUNK_BYTES = 4 * 1024 * 1024;
    let treeSha = baseCommit.tree.sha;
    let chunk = [];
    let chunkBytes = 0;
    const flush = async () => {
      if (!chunk.length) return;
      treeSha = (
        await gh(`/repos/${owner}/${repo}/git/trees`, {
          method: "POST",
          body: JSON.stringify({ base_tree: treeSha, tree: chunk }),
        })
      ).sha;
      chunk = [];
      chunkBytes = 0;
    };
    for (const entry of treeEntries) {
      const size = (entry.content?.length || 0) + 200;
      if (chunkBytes + size > MAX_CHUNK_BYTES) await flush();
      chunk.push(entry);
      chunkBytes += size;
    }
    await flush();
    const newTree = { sha: treeSha };
    const newCommit = await gh(`/repos/${owner}/${repo}/git/commits`, {
      method: "POST",
      body: JSON.stringify({ message, tree: newTree.sha, parents: [baseCommitSha] }),
    });
    await gh(`/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
      method: "PATCH",
      body: JSON.stringify({ sha: newCommit.sha }),
    });

    return textResult({
      commit_sha: newCommit.sha,
      html_url: `https://github.com/${owner}/${repo}/commit/${newCommit.sha}`,
      files_uploaded: treeEntries.length,
      skipped,
    });
  }
);

server.registerTool(
  "create_release",
  {
    title: "Create release",
    description: "Publish a GitHub release (tag) for a repository.",
    inputSchema: {
      owner: z.string(),
      repo: z.string(),
      tag_name: z.string(),
      name: z.string().optional(),
      body: z.string().optional(),
      target_commitish: z.string().optional().describe("Branch or commit SHA to tag; defaults to default branch"),
      draft: z.boolean().optional().default(false),
      prerelease: z.boolean().optional().default(false),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  async ({ owner, repo, tag_name, name, body, target_commitish, draft, prerelease }) => {
    const release = await gh(`/repos/${owner}/${repo}/releases`, {
      method: "POST",
      body: JSON.stringify({
        tag_name,
        name,
        body,
        target_commitish,
        draft: !!draft,
        prerelease: !!prerelease,
      }),
    });
    return textResult({ html_url: release.html_url, id: release.id, tag_name: release.tag_name });
  }
);

server.registerTool(
  "delete_repository",
  {
    title: "Delete repository",
    description:
      "Permanently delete a GitHub repository. Irreversible — requires the token to have the 'delete_repo' scope (classic PAT) in addition to 'repo'.",
    inputSchema: {
      owner: z.string(),
      repo: z.string(),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  async ({ owner, repo }) => {
    await gh(`/repos/${owner}/${repo}`, { method: "DELETE" });
    return textResult({ deleted: true, full_name: `${owner}/${repo}` });
  }
);

server.registerTool(
  "list_repositories",
  {
    title: "List repositories",
    description: "List repositories the token can see, newest-updated first.",
    inputSchema: {
      affiliation: z
        .string()
        .optional()
        .default("owner,collaborator,organization_member")
        .describe("Comma-separated: owner, collaborator, organization_member"),
      visibility: z.enum(["all", "public", "private"]).optional().default("all"),
      per_page: z.number().int().min(1).max(100).optional().default(100),
      page: z.number().int().min(1).optional().default(1),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  },
  async ({ affiliation, visibility, per_page, page }) => {
    const qs = new URLSearchParams({
      affiliation,
      visibility,
      sort: "updated",
      per_page: String(per_page),
      page: String(page),
    });
    const repos = await gh(`/user/repos?${qs}`);
    return textResult(
      repos.map((r) => ({
        full_name: r.full_name,
        private: r.private,
        language: r.language,
        updated_at: r.updated_at,
        html_url: r.html_url,
      }))
    );
  }
);

// The token carries far more authority than the tools above use (security
// events, deployments, commit statuses, invitations, org and gist access).
// Rather than one wrapper per endpoint, expose the API directly — anything the
// token is allowed to do becomes reachable without new code.
export function assertApiPath(p) {
  // Keep the request pinned to api.github.com: a value like "https://evil/x" or
  // "//evil/x" would otherwise be sent verbatim and leak the bearer token to
  // another host.
  if (typeof p !== "string" || !p.startsWith("/") || p.startsWith("//")) {
    throw new Error(`path must be an api.github.com path beginning with a single "/", got: ${p}`);
  }
  return p;
}

server.registerTool(
  "github_request",
  {
    title: "Raw GitHub API request",
    description:
      "Make an arbitrary authenticated call to api.github.com with the configured token. " +
      "Use for anything the dedicated tools do not cover: code scanning and secret scanning " +
      "alerts, deployments, commit statuses, repository invitations, issues, pull requests, " +
      "orgs, gists. Path is everything after https://api.github.com, e.g. " +
      "'/repos/OWNER/REPO/code-scanning/alerts'. Carries the token's full authority, " +
      "including destructive verbs.",
    inputSchema: {
      method: z.enum(["GET", "POST", "PATCH", "PUT", "DELETE"]).optional().default("GET"),
      path: z.string().describe("API path beginning with '/', query string included"),
      body: z.record(z.any()).optional().describe("JSON body for POST/PATCH/PUT"),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  async ({ method, path: apiPath, body }) => {
    assertApiPath(apiPath);
    const result = await gh(apiPath, {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return textResult(result ?? { ok: true, status: "no content" });
  }
);

// Only start the server when run as a program, so tests can import this file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
