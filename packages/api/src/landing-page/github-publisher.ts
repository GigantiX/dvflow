import type { Env } from '../env'
import { ApiFailure } from '../http/errors'

export type LpFileChange = {
  /** Path relatif di branch `lp-pages`, mis. `public/01/shopee-jakarta/index.html`. */
  path: string
  /** Isi HTML UTF-8, atau `null` untuk menghapus file. */
  content: string | null
}

type GitHubRefResponse = { object?: { sha?: string } }
type GitHubCommitResponse = { sha?: string; tree?: { sha?: string } }
type GitHubBlobResponse = { sha?: string }
type GitHubTreeResponse = { sha?: string }

const DEFAULT_GITHUB_API = 'https://api.github.com'
const DEFAULT_REPO = 'GigantiX/dvflow'
const DEFAULT_BRANCH = 'lp-pages'
const PROTECTED_BRANCHES = new Set(['main', 'master', 'production', 'prod'])
const MAX_COMMIT_RETRIES = 3

/**
 * Commit atomik file HTML Landing Page ke branch khusus `lp-pages` lewat GitHub Git Trees API.
 *
 * Keamanan:
 * - Menolak keras target branch `main`/`master` agar kode aplikasi utama tidak pernah tersentuh.
 * - Tambah + hapus (mis. saat ganti slug/kode pengiklan) dilakukan dalam 1 commit atomik.
 * - Auto-retry saat `409`/`422` fast-forward conflict (2 user publish bersamaan).
 */
export async function commitLpFilesToGitHub(
  env: Env,
  changes: LpFileChange[],
  commitMessage: string,
): Promise<{ commitSha: string }> {
  const token = (env.LP_GITHUB_TOKEN ?? '').trim()
  const repo = (env.LP_GITHUB_REPO ?? DEFAULT_REPO).trim()
  const branch = (env.LP_GITHUB_BRANCH ?? DEFAULT_BRANCH).trim()
  const apiBase = (env.LP_GITHUB_API_BASE ?? DEFAULT_GITHUB_API).replace(/\/+$/, '')

  if (!token || !repo || !repo.includes('/')) {
    throw new ApiFailure('LP_STORAGE_NOT_CONFIGURED', 'lp_github_not_configured')
  }
  if (!branch || PROTECTED_BRANCHES.has(branch.toLowerCase())) {
    throw new ApiFailure(
      'LP_STORAGE_NOT_CONFIGURED',
      `lp_github_branch_forbidden:${branch}`,
      'Branch publish Landing Page tidak boleh mengarah ke branch utama aplikasi.',
    )
  }

  for (const change of changes) {
    if (!change.path.startsWith('public/') || change.path.includes('..')) {
      throw new ApiFailure('INVALID_ARGUMENT', `lp_invalid_repo_path:${change.path}`)
    }
  }

  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'content-type': 'application/json',
    'user-agent': 'divination-lp-publisher',
    'x-github-api-version': '2022-11-28',
  }

  let lastError = ''
  for (let attempt = 1; attempt <= MAX_COMMIT_RETRIES; attempt += 1) {
    // 1. Baca HEAD ref branch lp-pages
    const refRes = await githubFetch(
      `${apiBase}/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
      { method: 'GET', headers },
    )
    if (!refRes.ok) {
      throw new ApiFailure('LP_PUBLISH_FAILED', `github_ref_${refRes.status}`)
    }
    const refBody = (await refRes.json()) as GitHubRefResponse
    const headCommitSha = refBody.object?.sha
    if (!headCommitSha) {
      throw new ApiFailure('LP_PUBLISH_FAILED', 'github_ref_missing_sha')
    }

    // 2. Filter file hapus yang benar-benar ada di branch agar Git Trees API tidak 422
    const effectiveChanges: LpFileChange[] = []
    for (const change of changes) {
      if (change.content !== null) {
        effectiveChanges.push(change)
        continue
      }
      const checkRes = await githubFetch(
        `${apiBase}/repos/${repo}/contents/${encodePathSegments(change.path)}?ref=${encodeURIComponent(branch)}`,
        { method: 'GET', headers },
      )
      if (checkRes.status === 404) continue
      if (!checkRes.ok) {
        throw new ApiFailure('LP_PUBLISH_FAILED', `github_contents_check_${checkRes.status}`)
      }
      effectiveChanges.push(change)
    }

    if (effectiveChanges.length === 0) {
      return { commitSha: headCommitSha }
    }

    // 3. Baca base tree SHA dari commit HEAD
    const commitRes = await githubFetch(`${apiBase}/repos/${repo}/git/commits/${headCommitSha}`, {
      method: 'GET',
      headers,
    })
    if (!commitRes.ok) {
      throw new ApiFailure('LP_PUBLISH_FAILED', `github_commit_get_${commitRes.status}`)
    }
    const commitBody = (await commitRes.json()) as GitHubCommitResponse
    const baseTreeSha = commitBody.tree?.sha
    if (!baseTreeSha) {
      throw new ApiFailure('LP_PUBLISH_FAILED', 'github_commit_missing_tree')
    }

    // 4. Buat blob untuk tiap file baru/diubah
    const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string | null }> = []
    for (const change of effectiveChanges) {
      if (change.content === null) {
        treeEntries.push({ path: change.path, mode: '100644', type: 'blob', sha: null })
        continue
      }
      const blobRes = await githubFetch(`${apiBase}/repos/${repo}/git/blobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ content: change.content, encoding: 'utf-8' }),
      })
      if (!blobRes.ok) {
        throw new ApiFailure('LP_PUBLISH_FAILED', `github_blob_${blobRes.status}`)
      }
      const blobBody = (await blobRes.json()) as GitHubBlobResponse
      if (!blobBody.sha) {
        throw new ApiFailure('LP_PUBLISH_FAILED', 'github_blob_missing_sha')
      }
      treeEntries.push({ path: change.path, mode: '100644', type: 'blob', sha: blobBody.sha })
    }

    // 5. Buat tree baru berbasis baseTreeSha
    const treeRes = await githubFetch(`${apiBase}/repos/${repo}/git/trees`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
    })
    if (!treeRes.ok) {
      throw new ApiFailure('LP_PUBLISH_FAILED', `github_tree_${treeRes.status}`)
    }
    const treeBody = (await treeRes.json()) as GitHubTreeResponse
    if (!treeBody.sha) {
      throw new ApiFailure('LP_PUBLISH_FAILED', 'github_tree_missing_sha')
    }

    // 6. Buat commit baru
    const newCommitRes = await githubFetch(`${apiBase}/repos/${repo}/git/commits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: commitMessage,
        tree: treeBody.sha,
        parents: [headCommitSha],
      }),
    })
    if (!newCommitRes.ok) {
      throw new ApiFailure('LP_PUBLISH_FAILED', `github_commit_create_${newCommitRes.status}`)
    }
    const newCommitBody = (await newCommitRes.json()) as GitHubCommitResponse
    if (!newCommitBody.sha) {
      throw new ApiFailure('LP_PUBLISH_FAILED', 'github_commit_create_missing_sha')
    }

    // 7. Majukan ref heads/lp-pages (fast-forward only)
    const patchRefRes = await githubFetch(
      `${apiBase}/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ sha: newCommitBody.sha, force: false }),
      },
    )
    if (patchRefRes.ok) {
      return { commitSha: newCommitBody.sha }
    }
    if ((patchRefRes.status === 409 || patchRefRes.status === 422) && attempt < MAX_COMMIT_RETRIES) {
      lastError = `github_ref_race_${patchRefRes.status}`
      continue
    }
    throw new ApiFailure('LP_PUBLISH_FAILED', `github_ref_patch_${patchRefRes.status}`)
  }

  throw new ApiFailure('LP_PUBLISH_FAILED', lastError || 'github_publish_exhausted')
}

function encodePathSegments(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

async function githubFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    throw new ApiFailure('LP_PUBLISH_FAILED', 'github_network_error')
  }
}
