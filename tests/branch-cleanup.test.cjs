// Post-merge branch cleanup (tools/git/cleanup-branch.mjs) against throwaway repositories: a bare "origin" and a clone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
let passed = 0;
const sh = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const write = (dir, file, text) => fs.writeFileSync(path.join(dir, file), text);
const commit = (dir, file, text, message) => { write(dir, file, text); sh(dir, 'add', file); sh(dir, 'commit', '-q', '-m', message); };
const hasBranch = (dir, name) => spawnSync('git', ['show-ref', '--verify', '--quiet', `refs/heads/${name}`], { cwd: dir }).status === 0;

(async () => {
  const { cleanupBranch, CleanupRefused } = await import(pathToFileURL(path.join(root, 'tools/git/cleanup-branch.mjs')).href);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-cleanup-'));
  const scenario = async (name, fn) => {
    const dir = path.join(temp, String(passed));
    const origin = `${dir}-origin.git`;
    sh(temp, 'init', '-q', '--bare', '-b', 'main', origin);
    sh(temp, 'clone', '-q', origin, dir);
    for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) sh(dir, 'config', k, v);
    commit(dir, 'base.txt', 'base\n', 'base');
    sh(dir, 'push', '-q', '-u', 'origin', 'main');
    await fn(dir);
    passed++;
    console.log('PASS ' + name);
  };
  const run = (dir, branch, options = {}) => cleanupBranch({ cwd: dir, branch, gh: false, ...options });
  const refused = (dir, branch, pattern, options) => assert.throws(() => run(dir, branch, options), e => e instanceof CleanupRefused && pattern.test(e.message));
  const branchWith = (dir, name, files) => {
    sh(dir, 'switch', '-q', '-c', name, 'main');
    for (const [file, text] of files) commit(dir, file, text, `${name}: ${file}`);
    sh(dir, 'push', '-q', '-u', 'origin', name);
    sh(dir, 'switch', '-q', 'main');
  };
  // Squash-merge the branch on "GitHub": one commit with the branch's combined changes, pushed to origin/main from a side clone.
  const squashOnOrigin = (dir, name, { deleteRemote = false } = {}) => {
    const side = `${dir}-side`;
    sh(temp, 'clone', '-q', `${dir}-origin.git`, side);
    for (const [k, v] of [['user.name', 'Hub'], ['user.email', 'hub@example.invalid'], ['commit.gpgsign', 'false']]) sh(side, 'config', k, v);
    sh(side, 'merge', '-q', '--squash', `origin/${name}`);
    sh(side, 'commit', '-q', '-m', `${name} (#1)`);
    sh(side, 'push', '-q', 'origin', 'main');
    if (deleteRemote) sh(side, 'push', '-q', 'origin', '--delete', name);
    fs.rmSync(side, { recursive: true, force: true });
  };

  await scenario('a merge-commit branch is deleted, main fast-forwards and the tip is reported', async dir => {
    branchWith(dir, 'feat/a', [['a.txt', 'a\n']]);
    const tip = sh(dir, 'rev-parse', 'feat/a');
    sh(dir, 'merge', '-q', '--no-ff', '-m', 'merge', 'feat/a');
    sh(dir, 'push', '-q', 'origin', 'main');
    sh(dir, 'reset', '-q', '--hard', 'HEAD~1'); // local main behind origin/main, as after a merge on GitHub
    const result = run(dir, 'feat/a');
    assert.equal(result.deleted, true);
    assert.equal(result.tip, tip);
    assert.match(result.evidence, /ancestor/);
    assert.equal(hasBranch(dir, 'feat/a'), false);
    assert.equal(sh(dir, 'rev-parse', 'main'), sh(dir, 'rev-parse', 'origin/main'), 'local main fast-forwarded');
  });

  await scenario('a squash-merged branch is verified by content and deleted while its upstream is still known', async dir => {
    branchWith(dir, 'fix/b', [['b.txt', 'one\n'], ['b2.txt', 'two\n']]);
    squashOnOrigin(dir, 'fix/b');
    sh(dir, 'switch', '-q', 'fix/b'); // checked out here: the tool switches to main first
    const result = run(dir, 'fix/b');
    assert.equal(result.deleted, true);
    assert.match(result.evidence, /changes nothing/);
    assert.equal(sh(dir, 'symbolic-ref', '--short', 'HEAD'), 'main');
  });

  await scenario('when git branch -d refuses (squash merge, upstream already pruned) the tool stops and keeps the branch', async dir => {
    branchWith(dir, 'fix/c', [['c.txt', 'one\n'], ['c2.txt', 'two\n']]);
    squashOnOrigin(dir, 'fix/c', { deleteRemote: true });
    sh(dir, 'fetch', '-q', '--prune', 'origin');
    refused(dir, 'fix/c', /branch -d fix\/c refused.*never uses -D/s);
    assert.equal(hasBranch(dir, 'fix/c'), true);
  });

  await scenario('work that is not on main stops the cleanup', async dir => {
    branchWith(dir, 'feat/d', [['d.txt', 'd\n']]);
    refused(dir, 'feat/d', /not on origin\/main/);
    assert.equal(hasBranch(dir, 'feat/d'), true);
  });

  await scenario('unpushed commits, uncommitted changes, own stashes and main itself stop the cleanup; dry run deletes nothing', async dir => {
    branchWith(dir, 'feat/e', [['e.txt', 'e\n']]);
    squashOnOrigin(dir, 'feat/e');
    const tip = sh(dir, 'rev-parse', 'feat/e');

    assert.equal(run(dir, 'feat/e', { dryRun: true }).deleted, false);
    assert.equal(hasBranch(dir, 'feat/e'), true, 'dry run keeps the branch');

    sh(dir, 'switch', '-q', 'feat/e');
    write(dir, 'e.txt', 'edited\n');
    refused(dir, 'feat/e', /uncommitted changes/);
    sh(dir, 'stash', 'push', '-q');
    sh(dir, 'switch', '-q', 'main');
    refused(dir, 'feat/e', /stashes of its own/);
    sh(dir, 'stash', 'drop', '-q');

    sh(dir, 'switch', '-q', 'feat/e');
    sh(dir, 'commit', '-q', '--allow-empty', '-m', 'unpushed');
    sh(dir, 'switch', '-q', 'main');
    refused(dir, 'feat/e', /commit\(s\) that origin\/feat\/e lacks/);
    sh(dir, 'branch', '-f', 'feat/e', tip);

    refused(dir, 'main', /other than main/);
    refused(dir, 'no/such', /no local branch/);
    assert.equal(run(dir, 'feat/e').deleted, true, 'clean again, so it is deleted');
  });

  await scenario('a branch checked out in another worktree is left for that worktree to be removed first', async dir => {
    branchWith(dir, 'feat/f', [['f.txt', 'f\n']]);
    squashOnOrigin(dir, 'feat/f');
    sh(dir, 'worktree', 'add', '-q', `${dir}-wt`, 'feat/f');
    refused(dir, 'feat/f', /checked out in the worktree/);
    assert.equal(hasBranch(dir, 'feat/f'), true);
  });

  fs.rmSync(temp, { recursive: true, force: true });
  console.log(`branch cleanup: ${passed} scenarios passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
