#!/usr/bin/env node
/**
 * Post-merge cleanup of one task branch (docs/GITHUB_WORKFLOW.md, "Post-merge checklist"; AGENTS.md, "Branch cleanup").
 *
 *   npm run branch:cleanup -- <branch> [--dry-run] [--no-fetch] [--no-gh]
 *
 * Runs the checklist and stops at the first check that fails, saying why. It never forces anything:
 *  - the work must be on origin/main: the branch is an ancestor, `git cherry` finds no unmerged commit, or (squash
 *    merges) merging the branch into origin/main would change nothing;
 *  - no tracked changes when the branch is checked out here, no other worktree using it, no commits its upstream
 *    lacks, no stash of its own and (with `gh`) no open pull request from it;
 *  - local main is fast-forwarded only; the branch is deleted with `git branch -d` and the tool stops if git refuses.
 * Remote branches, other branches, worktrees and stashes are left alone. The deleted tip is printed for recovery.
 *
 * Exit codes: 0 deleted (or would be, with --dry-run); 1 usage; 2 a check failed, nothing deleted.
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAIN = 'main';
const REMOTE_MAIN = 'origin/main';

export class CleanupRefused extends Error {}

function runner(cwd) {
  return (args, { allowFail = false } = {}) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
    if (r.error) throw r.error;
    if (r.status !== 0 && !allowFail) throw new CleanupRefused(`git ${args.join(' ')} failed: ${(r.stderr || r.stdout).trim()}`);
    return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
  };
}

/** Open pull requests from `branch`, or null when `gh` cannot tell. */
function openPullRequests(cwd, branch) {
  const r = spawnSync('gh', ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'number', '--jq', '.[].number'], { cwd, encoding: 'utf8' });
  if (r.error || r.status !== 0) return null;
  return r.stdout.split('\n').map(s => s.trim()).filter(Boolean);
}

/**
 * Check, then (unless dryRun) delete. Returns { branch, tip, evidence, notes, deleted }; throws CleanupRefused with the
 * failed check otherwise. `log` receives one line per step.
 */
export function cleanupBranch({ cwd, branch, dryRun = false, fetch = true, gh = true, log = () => {} }) {
  const git = runner(cwd);
  const notes = [];
  if (!branch || branch === MAIN || branch.startsWith('-')) throw new CleanupRefused(`refusing to clean up "${branch ?? ''}": name a task branch other than ${MAIN}`);
  if (!git(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true }).ok) throw new CleanupRefused(`no local branch named ${branch}`);

  // 1. Confirm the merge. Only main is fetched here: the branch's remote-tracking ref is kept until after `branch -d`,
  //    which accepts a branch that matches its upstream (the usual case after a squash merge).
  if (fetch) { git(['fetch', '--quiet', 'origin', `+refs/heads/${MAIN}:refs/remotes/${REMOTE_MAIN}`]); log(`fetched ${REMOTE_MAIN}`); }
  if (!git(['rev-parse', '--verify', '--quiet', REMOTE_MAIN], { allowFail: true }).ok) throw new CleanupRefused(`${REMOTE_MAIN} is missing; fetch it first`);
  const tip = git(['rev-parse', `refs/heads/${branch}`]).out;

  // 2. Verify no unique work will be lost.
  let evidence;
  if (git(['merge-base', '--is-ancestor', tip, REMOTE_MAIN], { allowFail: true }).ok) evidence = `every commit is an ancestor of ${REMOTE_MAIN}`;
  else if (!git(['cherry', REMOTE_MAIN, tip]).out.split('\n').some(line => line.startsWith('+'))) evidence = `git cherry: every commit has an equivalent patch on ${REMOTE_MAIN}`;
  else {
    const merged = git(['merge-tree', '--write-tree', REMOTE_MAIN, tip], { allowFail: true });
    const mainTree = git(['rev-parse', `${REMOTE_MAIN}^{tree}`]).out;
    if (merged.ok && merged.out.split('\n')[0] === mainTree) evidence = `merging the branch into ${REMOTE_MAIN} changes nothing (squash or rebase merge)`;
    else throw new CleanupRefused(`${branch} has work that is not on ${REMOTE_MAIN}: \`git cherry ${REMOTE_MAIN} ${branch}\` lists it, and merging it would change main`);
  }
  log(`work is on ${REMOTE_MAIN}: ${evidence}`);

  const worktrees = git(['worktree', 'list', '--porcelain']).out.split(/\n\n+/).map(block => ({
    path: (block.match(/^worktree (.+)$/m) || [])[1],
    branch: (block.match(/^branch refs\/heads\/(.+)$/m) || [])[1],
  }));
  const here = path.resolve(git(['rev-parse', '--show-toplevel']).out);
  const other = worktrees.find(w => w.branch === branch && path.resolve(w.path) !== here);
  if (other) throw new CleanupRefused(`${branch} is checked out in the worktree ${other.path}; remove that worktree first if it was made for this task (git worktree remove, never --force)`);
  const current = git(['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFail: true }).out;
  if (current === branch) {
    const tracked = git(['status', '--porcelain', '--untracked-files=no']).out;
    if (tracked) throw new CleanupRefused(`${branch} is checked out here with uncommitted changes:\n${tracked}`);
  }
  const untracked = git(['status', '--porcelain', '--untracked-files=normal']).out.split('\n').filter(l => l.startsWith('??'));
  if (untracked.length) notes.push(`untracked files stay where they are (${untracked.length}): ${untracked.map(l => l.slice(3)).join(', ')}`);

  const upstream = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', `${branch}@{upstream}`], { allowFail: true });
  if (upstream.ok) {
    const unpushed = git(['rev-list', '--count', `${upstream.out}..${tip}`]).out;
    if (unpushed !== '0') throw new CleanupRefused(`${branch} has ${unpushed} commit(s) that ${upstream.out} lacks; push or inspect them first`);
  }
  const ownStashes = git(['stash', 'list']).out.split('\n').filter(line => new RegExp(`: (?:WIP on|On) ${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:`).test(line));
  if (ownStashes.length) throw new CleanupRefused(`${branch} has stashes of its own, which cleanup never drops:\n${ownStashes.join('\n')}`);

  if (gh) {
    const open = openPullRequests(cwd, branch);
    if (open === null) notes.push('could not ask GitHub about open pull requests (gh unavailable); checked locally only');
    else if (open.length) throw new CleanupRefused(`${branch} still has open pull request(s): ${open.map(n => '#' + n).join(', ')}`);
  }

  if (dryRun) { log(`dry run: would update ${MAIN} and delete ${branch} (tip ${tip})`); return { branch, tip, evidence, notes, deleted: false }; }

  // 3. Update main locally, fast-forward only.
  if (current === branch || current === MAIN) {
    if (current === branch) git(['switch', '--quiet', MAIN]);
    git(['merge', '--quiet', '--ff-only', REMOTE_MAIN]);
  } else if (git(['show-ref', '--verify', '--quiet', `refs/heads/${MAIN}`], { allowFail: true }).ok) {
    const ff = git(['fetch', '--quiet', '.', `${REMOTE_MAIN}:${MAIN}`], { allowFail: true });
    if (!ff.ok) notes.push(`local ${MAIN} was not updated (${ff.err}); it is unaffected`);
  }
  log(`${MAIN} updated from ${REMOTE_MAIN} where it could fast-forward`);

  // 5. Delete with -d only.
  const removed = git(['branch', '-d', branch], { allowFail: true });
  if (!removed.ok) throw new CleanupRefused(`git branch -d ${branch} refused (${removed.err}). The work is on ${REMOTE_MAIN} (${evidence}), but this tool never uses -D: ask before deleting it another way`);
  log(`deleted ${branch} (was ${tip}); recover with: git branch ${branch} ${tip}`);
  if (fetch) git(['fetch', '--quiet', '--prune', 'origin']);
  return { branch, tip, evidence, notes, deleted: true };
}

function main(argv) {
  const flags = new Set(argv.filter(a => a.startsWith('--')));
  const names = argv.filter(a => !a.startsWith('--'));
  const unknown = [...flags].filter(f => !['--dry-run', '--no-fetch', '--no-gh'].includes(f));
  if (names.length !== 1 || unknown.length) {
    console.error('usage: npm run branch:cleanup -- <branch> [--dry-run] [--no-fetch] [--no-gh]');
    return 1;
  }
  try {
    const result = cleanupBranch({ cwd: process.cwd(), branch: names[0], dryRun: flags.has('--dry-run'), fetch: !flags.has('--no-fetch'), gh: !flags.has('--no-gh'), log: line => console.log(line) });
    for (const note of result.notes) console.log(`note: ${note}`);
    console.log('Remote branches are left alone; deleting one needs authorization.');
    return 0;
  } catch (error) {
    if (!(error instanceof CleanupRefused)) throw error;
    console.error(`stopped: ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
