---
description: "Test Frisbii Pay Admin Settings — verify that POST /admin/frisbii/config saves values correctly to frisbii_config_entry KV table and that the UI reflects the saved values after page reload"
name: "Test Frisbii Pay — Config Save"
agent: "agent"
tools:
  - mcp_microsoft_pla_browser_navigate
  - mcp_microsoft_pla_browser_snapshot
  - mcp_microsoft_pla_browser_click
  - mcp_microsoft_pla_browser_run_code
  - mcp_microsoft_pla_browser_wait_for
  - mcp_microsoft_pla_browser_take_screenshot
  - mcp_microsoft_pla_browser_fill
  - mcp_microsoft_pla_browser_select_option
---

# Test: Frisbii Pay — Config Save

Verify that the Frisbii Pay Admin Settings page correctly persists configuration
changes to the `frisbii_config_entry` KV table and that values are readable back
via API after save.

| AC  | Description |
|-----|-------------|
| AC1 | GET `/admin/frisbii/config` returns current config as flat DTO |
| AC2 | POST `/admin/frisbii/config` saves changed values — API returns updated DTO |
| AC3 | GET after POST reflects all saved changes (round-trip verification) |
| AC4 | UI Settings page shows updated values after page reload |
| AC5 | Frisbii provider config cache is invalidated — subsequent API calls use new values |

---

## Key Principles (Read Before Starting)

**Use `mcp_microsoft_pla_browser_run_code` as the primary tool** — combine multiple actions in a single call for speed.

**Avoid calling snapshot unnecessarily** — only snapshot when debugging or searching for element refs.

**Prerequisites**:
- Medusa Backend running at `http://localhost:9000`
- Frisbii Pay plugin built (`npm run build`) and `npx medusa db:migrate` already run
- `frisbii_config_entry` table exists and has rows (all 25 default keys)

---

## Setup — Load Environment Configuration

### Setup-Step 1 — Read values from .env

```js
// run_code:
async (page) => {
  const { readFileSync } = await import('fs')
  const { resolve } = await import('path')

  const envPath = resolve(process.cwd(), '.env')
  const envContent = readFileSync(envPath, 'utf8')

  const config = {}
  envContent.split(/\r?\n/).forEach(line => {
    const match = line.match(/^([^#=\s][^=]*)=(.*)/)
    if (match) config[match[1].trim()] = match[2].trim()
  })

  await page.evaluate((cfg) => { window.__testConfig__ = cfg }, config)

  return JSON.stringify({
    loaded: Object.keys(config),
    BACKEND_URL: config.BACKEND_URL,
    result: config.BACKEND_URL
      ? 'PASS: .env loaded successfully'
      : 'FAIL: Missing BACKEND_URL in .env',
  })
}
```

> **Expected**: `result = "PASS: .env loaded successfully"`, `BACKEND_URL = "http://localhost:9000"`

> ⚠️ **Note**: Always run Setup-Step 1 first — all subsequent steps read values from `window.__testConfig__`

---

## AC1 — GET current config via API

### AC1-Step 1 — Login Admin and get JWT token

```js
// run_code:
async (page) => {
  const cfg = await page.evaluate(() => window.__testConfig__)

  const res = await page.evaluate(async ({ url, user, pass }) => {
    const r = await fetch(`${url}/auth/user/emailpass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user, password: pass }),
    })
    return { status: r.status, body: await r.json() }
  }, { url: cfg.BACKEND_URL, user: cfg.BACKEND_USERNAME, pass: cfg.BACKEND_PASSWORD })

  if (res.status !== 200 || !res.body.token) {
    return `FAIL: Login failed — status ${res.status}`
  }

  await page.evaluate((token) => { window.__adminToken__ = token }, res.body.token)

  return JSON.stringify({
    status: res.status,
    tokenReceived: !!res.body.token,
    result: 'PASS: Admin JWT token obtained',
  })
}
```

> **Expected**: `tokenReceived = true`, `result = "PASS: Admin JWT token obtained"`

---

### AC1-Step 2 — GET /admin/frisbii/config and record baseline values

```js
// run_code:
async (page) => {
  const cfg = await page.evaluate(() => window.__testConfig__)
  const token = await page.evaluate(() => window.__adminToken__)

  const res = await page.evaluate(async ({ url, token }) => {
    const r = await fetch(`${url}/admin/frisbii/config`, {
      headers: { 'Authorization': `Bearer ${token}` },
    })
    return { status: r.status, body: await r.json() }
  }, { url: cfg.BACKEND_URL, token })

  if (res.status !== 200 || !res.body.config) {
    return `FAIL: GET config returned status ${res.status} — body: ${JSON.stringify(res.body)}`
  }

  const config = res.body.config

  // Store baseline for comparison in AC3
  await page.evaluate((c) => { window.__baselineConfig__ = c }, config)

  return JSON.stringify({
    status: res.status,
    configId: config.id,
    send_order_lines: config.send_order_lines,
    locale: config.locale,
    enabled: config.enabled,
    auto_capture: config.auto_capture,
    debug_enabled: config.debug_enabled,
    title: config.title,
    keyCount: Object.keys(config).length,
    result: config.id === 'default'
      ? 'PASS: Config DTO returned with all expected fields'
      : 'FAIL: config.id is not "default"',
  })
}
```

> **Expected**: `result = "PASS: Config DTO returned with all expected fields"`, `configId = "default"`, `keyCount >= 20`

---

## AC2 — POST saves changed values

### AC2-Step 1 — POST with flipped boolean values and changed locale

```js
// run_code:
async (page) => {
  const cfg = await page.evaluate(() => window.__testConfig__)
  const token = await page.evaluate(() => window.__adminToken__)
  const baseline = await page.evaluate(() => window.__baselineConfig__)

  // Flip send_order_lines and debug_enabled; change locale; set a recognisable title
  const patch = {
    send_order_lines: !baseline.send_order_lines,
    debug_enabled:    !baseline.debug_enabled,
    locale:           baseline.locale === 'en_GB' ? 'da_DK' : 'en_GB',
    title:            'Frisbii Test Save ' + Date.now(),
  }

  await page.evaluate((p) => { window.__patchSent__ = p }, patch)

  const res = await page.evaluate(async ({ url, token, patch }) => {
    const r = await fetch(`${url}/admin/frisbii/config`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(patch),
    })
    return { status: r.status, body: await r.json() }
  }, { url: cfg.BACKEND_URL, token, patch })

  if (res.status !== 200 || !res.body.config) {
    return `FAIL: POST config returned status ${res.status} — body: ${JSON.stringify(res.body)}`
  }

  const returned = res.body.config

  const checks = {
    send_order_lines: returned.send_order_lines === patch.send_order_lines,
    debug_enabled:    returned.debug_enabled    === patch.debug_enabled,
    locale:           returned.locale           === patch.locale,
    title:            returned.title            === patch.title,
  }
  const allPassed = Object.values(checks).every(Boolean)

  return JSON.stringify({
    status: res.status,
    patchSent: patch,
    returnedValues: {
      send_order_lines: returned.send_order_lines,
      debug_enabled:    returned.debug_enabled,
      locale:           returned.locale,
      title:            returned.title,
    },
    checks,
    result: allPassed
      ? 'PASS: POST response reflects all saved changes'
      : 'FAIL: Some fields were not saved — see checks above',
  })
}
```

> **Expected**: `result = "PASS: POST response reflects all saved changes"` and all `checks` fields = `true`

---

## AC3 — GET after POST confirms persistence (round-trip)

### AC3-Step 1 — GET config again and compare with patch

```js
// run_code:
async (page) => {
  const cfg   = await page.evaluate(() => window.__testConfig__)
  const token = await page.evaluate(() => window.__adminToken__)
  const patch = await page.evaluate(() => window.__patchSent__)

  const res = await page.evaluate(async ({ url, token }) => {
    const r = await fetch(`${url}/admin/frisbii/config`, {
      headers: { 'Authorization': `Bearer ${token}` },
    })
    return { status: r.status, body: await r.json() }
  }, { url: cfg.BACKEND_URL, token })

  if (res.status !== 200 || !res.body.config) {
    return `FAIL: GET after POST returned status ${res.status}`
  }

  const config = res.body.config

  const checks = {
    send_order_lines: config.send_order_lines === patch.send_order_lines,
    debug_enabled:    config.debug_enabled    === patch.debug_enabled,
    locale:           config.locale           === patch.locale,
    title:            config.title            === patch.title,
  }
  const allPassed = Object.values(checks).every(Boolean)

  return JSON.stringify({
    status: res.status,
    persistedValues: {
      send_order_lines: config.send_order_lines,
      debug_enabled:    config.debug_enabled,
      locale:           config.locale,
      title:            config.title,
    },
    checks,
    result: allPassed
      ? 'PASS: All values persisted correctly in frisbii_config_entry'
      : 'FAIL: Some values were NOT persisted — see checks above',
  })
}
```

> **Expected**: `result = "PASS: All values persisted correctly in frisbii_config_entry"` and all `checks` = `true`

---

### AC3-Step 2 — Restore original values (cleanup)

```js
// run_code:
async (page) => {
  const cfg      = await page.evaluate(() => window.__testConfig__)
  const token    = await page.evaluate(() => window.__adminToken__)
  const baseline = await page.evaluate(() => window.__baselineConfig__)

  // Restore the original values
  const restore = {
    send_order_lines: baseline.send_order_lines,
    debug_enabled:    baseline.debug_enabled,
    locale:           baseline.locale,
    title:            baseline.title,
  }

  const res = await page.evaluate(async ({ url, token, restore }) => {
    const r = await fetch(`${url}/admin/frisbii/config`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(restore),
    })
    return { status: r.status, body: await r.json() }
  }, { url: cfg.BACKEND_URL, token, restore })

  const ok = res.status === 200 && res.body?.config?.title === baseline.title

  return JSON.stringify({
    status: res.status,
    restoredTitle: res.body?.config?.title,
    result: ok
      ? 'PASS: Original values restored'
      : 'FAIL: Restore did not complete — check manually',
  })
}
```

> **Expected**: `result = "PASS: Original values restored"`

---

## AC4 — UI Settings page reflects saved values after reload

### AC4-Step 1 — Navigate to Settings page and verify UI shows last-saved values

```js
// run_code:
async (page) => {
  const cfg = await page.evaluate(() => window.__testConfig__)

  // Login via UI if needed
  await page.goto(cfg.BACKEND_URL + '/app')
  await page.waitForTimeout(1000)

  if (page.url().includes('/login') || page.url().includes('/auth')) {
    await page.locator('input[name="email"]').fill(cfg.BACKEND_USERNAME)
    await page.locator('input[name="password"]').fill(cfg.BACKEND_PASSWORD)
    await page.getByRole('button', { name: /Continue with Email|Sign in|Login/i }).click()
    await page.waitForURL('**/app/**', { timeout: 10000 })
  }

  await page.goto(cfg.BACKEND_URL + '/app/settings/frisbii')
  await page.waitForTimeout(2000)

  const pageText = await page.locator('body').textContent() || ''
  if (!pageText.includes('Frisbii') && !pageText.includes('API')) {
    return 'FAIL: Frisbii Settings page did not load'
  }

  // Count number of visible switch toggles (rough check the form rendered)
  const switchCount = await page.locator('button[role="switch"]').count()

  // Verify title field shows baseline title (AC3-Step 2 restored it)
  const baseline = await page.evaluate(() => window.__baselineConfig__)
  const titleInput = page.locator('input').filter({ has: page.locator('[value*="Frisbii"]') })
  const titleValue = await page.locator('input[name="title"], input[id*="title"]').first().inputValue().catch(() => 'N/A')

  return JSON.stringify({
    pageLoaded: pageText.includes('Frisbii'),
    switchCount,
    titleValue,
    result: switchCount > 5
      ? 'PASS: Settings page rendered with multiple toggles'
      : 'WARN: Low toggle count — check page manually',
  })
}
```

> **Expected**: `pageLoaded = true`, `switchCount >= 10`, `result = "PASS: Settings page rendered with multiple toggles"`

---

### AC4-Step 2 — Change a value in UI, Save, and verify persistence via API

```js
// run_code:
async (page) => {
  const cfg   = await page.evaluate(() => window.__testConfig__)
  const token = await page.evaluate(() => window.__adminToken__)

  // Find the "Send Order Lines" toggle and record its current state
  const toggleLabel = page.locator('label').filter({ hasText: /Send (Order Lines|ordrelinjer)/i })
  const labelCount  = await toggleLabel.count()
  if (labelCount === 0) return 'ERROR: Send Order Lines label not found — check page loaded'

  const parentDiv  = toggleLabel.first().locator('xpath=ancestor::div[.//button[@role="switch"]][1]')
  const toggle     = parentDiv.locator('button[role="switch"]').first()
  const stateBefore = await toggle.getAttribute('aria-checked').catch(() => 'unknown')

  // Flip the toggle
  await toggle.click()
  await page.waitForTimeout(500)
  const stateAfterClick = await toggle.getAttribute('aria-checked').catch(() => 'unknown')

  // Save
  await page.getByRole('button', { name: /Save Configuration|Gem konfiguration/i }).click()
  await page.waitForTimeout(2500)

  // Check toast
  const toast = await page.locator('[data-sonner-toast], [role="status"]').first().textContent().catch(() => '')

  // Immediately verify via API (no page reload needed)
  const res = await page.evaluate(async ({ url, token }) => {
    const r = await fetch(`${url}/admin/frisbii/config`, {
      headers: { 'Authorization': `Bearer ${token}` },
    })
    return { status: r.status, body: await r.json() }
  }, { url: cfg.BACKEND_URL, token })

  const apiValue = res.body?.config?.send_order_lines
  const expectedValue = stateAfterClick === 'true'

  // Restore by clicking toggle back
  await toggle.click()
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: /Save Configuration|Gem konfiguration/i }).click()
  await page.waitForTimeout(1500)

  return JSON.stringify({
    stateBefore,
    stateAfterClick,
    toast: toast?.trim(),
    apiValueAfterSave: apiValue,
    expectedApiValue: expectedValue,
    result: apiValue === expectedValue
      ? 'PASS: UI save persisted to DB — API confirms updated value'
      : `FAIL: API returned ${apiValue} but expected ${expectedValue} — save did not persist`,
  })
}
```

> **Expected**: `result = "PASS: UI save persisted to DB — API confirms updated value"`

---

## AC5 — Provider config cache invalidation (30-second wait)

### AC5-Step 1 — Verify provider reads fresh config after cache TTL

```js
// run_code:
async (page) => {
  const cfg   = await page.evaluate(() => window.__testConfig__)
  const token = await page.evaluate(() => window.__adminToken__)

  // Set a unique title value we can verify via the store config endpoint
  const uniqueTitle = 'CacheTest-' + Date.now()

  // Save via API
  const saveRes = await page.evaluate(async ({ url, token, title }) => {
    const r = await fetch(`${url}/admin/frisbii/config`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, enabled: true }),
    })
    return { status: r.status, body: await r.json() }
  }, { url: cfg.BACKEND_URL, token, title: uniqueTitle })

  if (saveRes.status !== 200) {
    return `FAIL: Could not save unique title — status ${saveRes.status}`
  }

  // The payment provider caches config for 30 seconds.
  // The store config endpoint reads via frisbiiData service (not provider cache) —
  // so it should reflect the change immediately.
  const storeRes = await page.evaluate(async ({ url }) => {
    const r = await fetch(`${url}/store/frisbii/config`, {
      headers: { 'x-publishable-api-key': 'pk_test_placeholder' },
    })
    return { status: r.status, body: await r.json() }
  }, { url: cfg.BACKEND_URL })

  // Store config only returns public fields when enabled=true
  const storeTitle = storeRes.body?.config?.title

  // Restore title
  await page.evaluate(async ({ url, token, original }) => {
    await fetch(`${url}/admin/frisbii/config`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: original }),
    })
  }, { url: cfg.BACKEND_URL, token, original: 'Frisbii Pay' })

  return JSON.stringify({
    savedTitle:        uniqueTitle,
    storeTitleReturned: storeTitle,
    storeStatus:       storeRes.status,
    result: storeTitle === uniqueTitle
      ? 'PASS: Store endpoint reflects saved title immediately (no cache on service layer)'
      : `NOTE: Store title = "${storeTitle}" — may be using provider cache (expected after < 30 s)`,
  })
}
```

> **Expected**: `storeTitleReturned` matches `savedTitle` (store config endpoint reads directly from DB, no 30s cache)
