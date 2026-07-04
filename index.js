#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const TOKEN = process.env.GITHUB_PERSONAL_ACCESS_TOKEN || process.env.GITHUB_TOKEN;
if (!TOKEN) {
  console.error(
    "Missing token: set GITHUB_PERSONAL_ACCESS_TOKEN (or GITHUB_TOKEN) in the env for this MCP server."
  );
  process.exit(1);
}

const API = "https://api.github.com";

async function gh(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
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
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(`GitHub API ${options.method || "GET"} ${path} failed: ${res.status} ${JSON.stringify(body)}`);
  }
  return body;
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

const transport = new StdioServerTransport();
await server.connect(transport);
