# NPM Publishing Guide

## Overview

This guide covers the complete process for publishing `@rdsofthouse/medusa-plugin-frisbii-pay` to [npmjs.com](https://www.npmjs.com), from pre-publish verification through post-release tagging.

> **Platform note:** Commands are shown for both **macOS / Linux** (bash) and **Windows** (PowerShell). Use the section that matches your OS.

---

## Prerequisites

Before publishing, ensure you have:

- [ ] An [npmjs.com](https://www.npmjs.com) account
- [ ] Access to the `@rdsofthouse` npm organization (or use your own scope)
- [ ] Node.js v20+ and npm v9+ installed
- [ ] Git configured with your identity
- [ ] All changes committed and pushed to the repository

### Verify npm Account

**macOS / Linux and Windows (same command):**
```bash
npm whoami
# Expected: rdsofthouse  (your npm username)
```

If not logged in:
```bash
npm login
# Follow prompts: username, password, OTP (if 2FA enabled)
```

### Verify npm Organization Access

```bash
npm org ls rdsofthouse
# Should list your username with owner or developer role
# Expected: sahaki    owner
```

> **Windows note:** Do NOT use `npm org ls @rdsofthouse` in PowerShell — the `@` prefix triggers variable splatting and causes an error. Use `rdsofthouse` without `@`.

### Configure 2FA Authentication (if enabled)

If your npm account has **Two-Factor Authentication (2FA)** enabled (recommended), you have two options when publishing:

#### Option A: OTP — One-Time Password (interactive)

Pass the current OTP code from your Authenticator app directly to the publish command:

```bash
npm publish --tag beta --access public --otp=123456
```

Replace `123456` with the code shown in your Authenticator app at the moment you run the command. The code is only valid for ~30 seconds.

#### Option B: Granular Access Token (recommended for CI / repeated publishing)

A **Granular Access Token** with 2FA bypass lets you publish without entering an OTP each time. Set it up once per machine.

**Step 1 — Create the token on npmjs.com:**

1. Go to: `https://www.npmjs.com/settings/sahaki/tokens`
2. Click **Generate New Token → Granular Access Token**
3. Fill in the form:
   - **Token name:** e.g., `medusa-plugin-publish-laptop`
   - **Expiration:** set a reasonable expiry (e.g., 365 days)
   - **Packages and scopes:** select **Read and Write**
     - Scope: `@rdsofthouse`  ← grants write access to all packages in the org
   - **Organizations:** No access required
   - **Two-factor authentication:** check **"Require two-factor authentication"** → then enable **"Bypass two-factor authentication"**
4. Click **Generate Token** and copy the token (shown only once)

**Step 2 — Store the token in `.npmrc`:**

> **Security:** Never commit `.npmrc` containing tokens to git. Confirm `.npmrc` is in `.gitignore`.

**macOS / Linux:**
```bash
# Append auth token to user-level .npmrc (safe, not in project folder)
npm set "//registry.npmjs.org/:_authToken=npm_xxxxxxxxxxxxxxxxxxxx"

# Verify it was saved
cat ~/.npmrc
# Expected line: //registry.npmjs.org/:_authToken=npm_xxxx...
```

**Windows (PowerShell):**
```powershell
npm set "//registry.npmjs.org/:_authToken=npm_xxxxxxxxxxxxxxxxxxxx"

# Verify
Get-Content "$env:USERPROFILE\.npmrc"
# Expected line: //registry.npmjs.org/:_authToken=npm_xxxx...
```

**Step 3 — Publish normally (no `--otp` needed):**

```bash
npm publish --tag beta --access public
```

---

## Understanding Version Numbers

This project follows [Semantic Versioning](https://semver.org/):

```
MAJOR.MINOR.PATCH[-PRERELEASE]

Examples:
  0.1.0-beta.1   ← Beta pre-release (current)
  0.1.0-beta.2   ← Next beta
  0.1.0          ← Stable release
  0.2.0          ← Minor feature release
  1.0.0          ← Major release
```

| Version Type | When to Use | npm tag | npm install command |
|-------------|-------------|---------|---------------------|
| `beta.x` | New features, not production-ready | `beta` | `npm install pkg@beta` |
| `rc.x` | Release candidate, final testing | `next` | `npm install pkg@next` |
| Stable | Production-ready | `latest` | `npm install pkg` |

> **Rule:** Never skip from beta straight to `latest` without an RC phase if the change is significant.

---

## Step 1: Pre-Publish Checklist

Run through this checklist before every publish:

### 1.1 Check Git Status

**macOS / Linux:**
```bash
cd ~/path/to/medusa-plugin-frisbii-pay
git status
# Must be: "nothing to commit, working tree clean"

git log --oneline -5
# Verify the latest commits are what you intend to publish
```

**Windows (PowerShell):**
```powershell
cd D:\my_cource\medusa\001\medusa-plugin-frisbii-pay
git status
# Must be: "nothing to commit, working tree clean"

git log --oneline -5
```

### 1.2 Verify Current Version

```bash
node -e "console.log(require('./package.json').version)"
# Current: 0.1.0-beta.1
```

### 1.3 Check for Breaking Changes

Review `CHANGELOG.md` and ensure the version bump matches the change severity:

- Bug fixes only → bump PATCH (`0.1.0-beta.1` → `0.1.0-beta.2`)
- New features → bump MINOR (`0.1.0` → `0.2.0`)
- Breaking changes → bump MAJOR (`0.x.x` → `1.0.0`)

---

## Step 2: Bump Version

Update the version in `package.json`. Do this with `npm version` — it also creates a git commit and tag automatically.

### Bump to Next Beta

**macOS / Linux and Windows (same command):**
```bash
# For next beta iteration
npm version prerelease --preid=beta
# 0.1.0-beta.1 → 0.1.0-beta.2

# Or set an exact version
npm version 0.1.0-beta.2
```

### Bump to Stable

```bash
# From beta to stable patch release
npm version patch
# 0.1.0-beta.x → 0.1.1

# Or promote the beta version directly to stable
npm version 0.1.0
```

### Common Version Commands

| Command | Example Result | When to Use |
|---------|---------------|-------------|
| `npm version prerelease --preid=beta` | `0.1.0-beta.2` | Next beta iteration |
| `npm version prerelease --preid=rc` | `0.1.0-rc.1` | Release candidate |
| `npm version patch` | `0.1.1` | Bug fix release |
| `npm version minor` | `0.2.0` | New features |
| `npm version major` | `1.0.0` | Breaking changes |

> **Note:** `npm version` automatically commits the `package.json` change and creates a git tag (`v0.1.0-beta.2`). Push both with `git push --follow-tags`.

---

## Step 3: Build the Plugin

The `prepublishOnly` script in `package.json` runs `npm run build` automatically before publish. But run it manually first to catch any errors early:

**macOS / Linux:**
```bash
npm run build
# Expected: ✓ Plugin build completed successfully (3-4s)

# Verify build output exists
ls .medusa/server/src/ | head -10
```

**Windows (PowerShell):**
```powershell
npm run build
# Expected: ✓ Plugin build completed successfully (3-4s)

# Verify build output exists
Get-ChildItem .medusa\server\src | Select-Object -First 10
```

### Verify Build Artifacts

Confirm all exported paths exist in the build output:

**macOS / Linux:**
```bash
# Check all exports resolve
ls .medusa/server/src/index.js
ls .medusa/server/src/admin/index.js
ls .medusa/server/src/admin/index.mjs
ls .medusa/server/src/providers/frisbii/index.js
ls .medusa/server/src/modules/frisbii-data/index.js
ls .medusa/server/src/workflows/index.js
```

**Windows (PowerShell):**
```powershell
Test-Path .medusa\server\src\index.js
Test-Path .medusa\server\src\admin\index.js
Test-Path .medusa\server\src\providers\frisbii\index.js
Test-Path .medusa\server\src\modules\frisbii-data\index.js
# Each should return: True
```

---

## Step 4: Dry-Run — Verify What Will Be Published

**Always do a dry-run before the real publish.**

### 4.1 Inspect the Package Contents (npm pack)

`npm pack` creates a `.tgz` file identical to what would be uploaded to npm — without actually publishing.

**macOS / Linux:**
```bash
npm pack --dry-run
# Lists all files that will be included

# Or generate the actual tarball to inspect it
npm pack
# Creates: rdsofthouse-medusa-plugin-frisbii-pay-0.1.0-beta.2.tgz

# Inspect the tarball contents
tar -tzf rdsofthouse-medusa-plugin-frisbii-pay-*.tgz | head -30
```

**Windows (PowerShell):**
```powershell
npm pack --dry-run
# Lists all files that will be included

# Or generate the tarball
npm pack
# Creates: rdsofthouse-medusa-plugin-frisbii-pay-0.1.0-beta.2.tgz

# Inspect tarball (requires tar, available in Windows 10+)
# NOTE: tar.exe does not expand glob patterns — use PowerShell to resolve filename first
$tgz = (Get-ChildItem rdsofthouse-medusa-plugin-frisbii-pay-*.tgz | Select-Object -First 1).Name
tar -tzf $tgz | Select-Object -First 30
```

**Expected output — key files that must be present:**
```
package/.medusa/server/src/index.js
package/.medusa/server/src/index.d.ts
package/.medusa/server/src/admin/index.js
package/.medusa/server/src/admin/index.mjs
package/.medusa/server/src/providers/frisbii/index.js
package/.medusa/server/src/modules/frisbii-data/index.js
package/.medusa/server/src/modules/frisbii-data/migrations/...
package/.medusa/server/src/workflows/index.js
package/package.json
package/README.md
```

**Files that must NOT be present:**
```
src/                     ← TypeScript source (should not be published)
node_modules/            ← Dependencies (should never be included)
.env                     ← Environment variables (NEVER publish)
```

### 4.2 Publish Dry-Run

```bash
npm publish --dry-run --access public
# Simulates the full publish without uploading anything
# Shows: "Would publish to https://registry.npmjs.org"
```

---

## Step 5: Update CHANGELOG.md

Before publishing, update `CHANGELOG.md` to document what changed in this version.

Move entries from `[Unreleased]` to a new versioned section:

```markdown
## [0.1.0-beta.2] - 2026-05-26

### Added
- Switching between local and npm package versions documented in NPM_LINK_TESTING.md

### Fixed
- Auto-cancel job rewrite: now correctly queries sessions with order_id, verifies Reepay charge state before cancelling

### Changed
- Config KV store migrated to new format

[0.1.0-beta.2]: https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay/compare/v0.1.0-beta.1...v0.1.0-beta.2
```

---

## Step 6: Publish

### Publish a Beta Version

For pre-release versions (versions containing `-beta`, `-rc`, etc.), always use `--tag beta` (or `--tag next` for RC). This prevents the beta from becoming the default `latest` tag.

**macOS / Linux and Windows (same command):**
```bash
npm publish --tag beta --access public
```

**Expected output:**
```
npm notice name:          @rdsofthouse/medusa-plugin-frisbii-pay
npm notice version:       0.1.0-beta.2
npm notice filename:      rdsofthouse-medusa-plugin-frisbii-pay-0.1.0-beta.2.tgz
npm notice package size:  XX kB
npm notice unpacked size: XX kB
npm notice shasum:        ...
npm notice integrity:     sha512-...
npm notice total files:   XX
npm notice
+ @rdsofthouse/medusa-plugin-frisbii-pay@0.1.0-beta.2
```

> **Why `--access public`?** The package is scoped (`@rdsofthouse/`). By default, npm treats scoped packages as private (paid feature). `--access public` makes it publicly installable for free.

### Publish a Release Candidate

```bash
npm publish --tag next --access public
```

### Publish a Stable Release

```bash
# Stable versions get the "latest" tag automatically
npm publish --access public
```

> **Warning:** Only use `npm publish` without `--tag` for stable versions. If you accidentally publish a beta as `latest`, see the Troubleshooting section.

---

## Step 7: Post-Publish Steps

### 7.1 Push Git Tag to Remote

`npm version` created a local git tag. Push it to GitHub:

**macOS / Linux and Windows (same command):**
```bash
git push origin master --follow-tags
# Pushes commits AND the version tag (e.g., v0.1.0-beta.2)
```

> **`--follow-tags` only pushes annotated tags.** `npm version` creates annotated tags automatically, so this works as expected. However, if you bumped the version manually (by editing `package.json` directly instead of using `npm version`), you will need to create and push the tag explicitly:
> ```bash
> # Create an annotated tag manually
> git tag -a v0.1.0-beta.2 -m "Release v0.1.0-beta.2"
>
> # Then push it (either with --follow-tags or explicitly)
> git push origin master --follow-tags
> # or: git push origin v0.1.0-beta.2
> ```

### 7.2 Verify on npmjs.com

```bash
# Check the published version
npm show @rdsofthouse/medusa-plugin-frisbii-pay version
# Expected: 0.1.0-beta.2

# Check all available versions and dist-tags
npm show @rdsofthouse/medusa-plugin-frisbii-pay versions --json
npm show @rdsofthouse/medusa-plugin-frisbii-pay dist-tags
# Expected dist-tags:
# { beta: '0.1.0-beta.2', latest: '0.1.0' }   (when stable exists)
# { beta: '0.1.0-beta.2' }                       (beta only)
```

> **First-time publish behavior:** If this is the very first version ever published to npm (no prior versions exist), npm will set **both** the `beta` tag AND the `latest` tag to point to the same version — even when `--tag beta` was specified. This is npm's default behavior when there is no existing `latest`. The result will look like:
> ```
> { beta: '0.1.0-beta.2', latest: '0.1.0-beta.2' }
> ```
> This means users running `npm install @rdsofthouse/medusa-plugin-frisbii-pay` (without `@beta`) will get the beta version. This is expected for a new package with no stable release yet. When you publish a stable version in the future, `latest` will automatically move to it.

Also check the package page: `https://www.npmjs.com/package/@rdsofthouse/medusa-plugin-frisbii-pay`

### 7.3 Test the Published Package

Install the published version in a test backend to verify it works:

**macOS / Linux:**
```bash
cd ~/path/to/test-backend
npm unlink @rdsofthouse/medusa-plugin-frisbii-pay   # remove local link if present
npm install @rdsofthouse/medusa-plugin-frisbii-pay@beta
npm run dev
```

**Windows (PowerShell):**
```powershell
cd C:\projects\test-backend
npm unlink @rdsofthouse/medusa-plugin-frisbii-pay   # remove local link if present
npm install @rdsofthouse/medusa-plugin-frisbii-pay@beta
npm run dev
```

### 7.4 Create a GitHub Release (Optional but Recommended)

Go to: `https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay/releases/new`

- Tag: select the tag created by `npm version` (e.g., `v0.1.0`)
- Title: `v0.1.0`
- Body: paste the CHANGELOG entries for this version
- Check "This is a pre-release" for beta/rc versions

---

## Publish Workflow Summary

```
1. Commit all changes           git add . ; git commit -m "..."
2. Bump version                 npm version prerelease --preid=beta
3. Build                        npm run build
4. Inspect package              npm pack --dry-run
5. Update CHANGELOG.md          (manual edit)
6. Publish beta                 npm publish --tag beta --access public
7. Push to GitHub               git push origin master --follow-tags
8. Verify on npm                npm show @rdsofthouse/medusa-plugin-frisbii-pay dist-tags
9. Test published package       npm install @rdsofthouse/medusa-plugin-frisbii-pay@beta
```

---

## Troubleshooting

### Issue: E403 — "Two-factor authentication required to publish"

```
npm error code E403
npm error 403 Forbidden - Two-factor authentication or granular access token
npm error 403 with bypass 2fa enabled is required to publish packages.
```

Your account has 2FA enabled. Use one of two approaches:

**Quick fix — pass OTP inline:**
```bash
npm publish --tag beta --access public --otp=123456
# Replace 123456 with the current code from your Authenticator app
```

**Permanent fix — create a Granular Access Token:**

See the [Configure 2FA Authentication](#configure-2fa-authentication-if-enabled) section in Prerequisites. Create a token with "Bypass two-factor authentication" enabled, save it via `npm set "//registry.npmjs.org/:_authToken=npm_xxx"`, then publish normally.

### Issue: "You must be logged in to publish packages"

```bash
npm login
npm whoami   # verify login succeeded
```

### Issue: "You do not have permission to publish"

The package is scoped under `@rdsofthouse`. You must be a member of that npm org with publish rights:
```bash
npm org ls rdsofthouse        # check your role (omit @ to avoid PowerShell splatting issue)
npm access grant read-write @rdsofthouse:developers @rdsofthouse/medusa-plugin-frisbii-pay
```

### Issue: "Cannot publish over existing version"

You cannot overwrite a published version. Bump to the next version:
```bash
npm version prerelease --preid=beta
npm publish --tag beta --access public
```

### Issue: Beta was accidentally published as `latest`

Move the `latest` tag back to the correct stable version:
```bash
# Point "latest" back to the last known stable
npm dist-tag add @rdsofthouse/medusa-plugin-frisbii-pay@0.1.0 latest

# Mark the beta correctly
npm dist-tag add @rdsofthouse/medusa-plugin-frisbii-pay@0.1.0-beta.2 beta
```

### Issue: Missing files in published package

Check the `files` field in `package.json`:
```json
"files": [".medusa/server"]
```

If `.medusa/server` is empty (forgot to build), run `npm run build` before publishing.

### Issue: Exports not resolving for consumers

Verify all export paths exist in `.medusa/server/src/`:
```bash
# macOS / Linux
for path in src/index.js src/admin/index.js src/providers/frisbii/index.js src/modules/frisbii-data/index.js src/workflows/index.js; do
  [ -f ".medusa/server/$path" ] && echo "✓ $path" || echo "✗ MISSING: $path"
done
```

```powershell
# Windows
@("src/index.js","src/admin/index.js","src/providers/frisbii/index.js","src/modules/frisbii-data/index.js","src/workflows/index.js") | ForEach-Object {
  $p = ".medusa\server\$($_ -replace '/','\')";
  if (Test-Path $p) { "✓ $_" } else { "✗ MISSING: $_" }
}
```

### Issue: `.npmrc` or token problems

```bash
# Verify registry and auth token
npm config get registry
# Expected: https://registry.npmjs.org/

cat ~/.npmrc   # check for authToken entry
# Expected: //registry.npmjs.org/:_authToken=npm_xxxx
```

---

## npm Tag Management Reference

```bash
# List all dist-tags for the package
npm dist-tag ls @rdsofthouse/medusa-plugin-frisbii-pay

# Add or move a tag
npm dist-tag add @rdsofthouse/medusa-plugin-frisbii-pay@<version> <tag>

# Remove a tag (does not delete the version)
npm dist-tag rm @rdsofthouse/medusa-plugin-frisbii-pay <tag>

# Deprecate an old version (warns users who install it)
npm deprecate @rdsofthouse/medusa-plugin-frisbii-pay@0.1.0-beta.1 "Please upgrade to @beta"
```

---

## Additional Resources

- [NPM Link Testing Guide](./NPM_LINK_TESTING.md) — Test locally before publishing
- [Testing Guide](./TESTING.md) — Complete testing documentation
- [Installation Guide](./INSTALLATION.md) — How consumers install the plugin
- [CHANGELOG](../CHANGELOG.md) — Version history
- [npm docs: Publishing scoped packages](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages)
- [Semantic Versioning](https://semver.org/)
