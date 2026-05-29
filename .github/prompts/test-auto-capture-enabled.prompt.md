---
description: "Test auto_capture = true — verify that Frisbii Pay automatically captures (settles) payment immediately after authorization without any manual action in Admin"
name: "Test Frisbii Pay — Auto Capture = true"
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

# Test: Frisbii Pay — Auto Capture = true

Test that when **Auto Capture = ON (true)** is set in Admin Settings:
- The Reepay session is created with `settle: true` — Reepay auto-settles immediately after the card is charged
- The Medusa order payment status is **Captured / Paid** without the Admin manually clicking Capture
- The Frisbii Invoice widget shows **Settled** state (green), not Authorized (orange)
- The Billwerk+ invoice shows **Settled** state with the correct amount

| AC | Description |
|----|-------------|
| AC1 | Admin Settings: "Auto Capture" toggle saves `true` correctly |
| AC2 | Checkout succeeds — Reepay session created with `settle: true`, card entered, 3DS passed |
| AC3 | Medusa Admin order shows payment **Captured** automatically (no manual capture needed) |
| AC4 | Frisbii Invoice widget shows **Settled** state and correct amount |
| AC5 | Billwerk+ invoice shows **Settled** state with correct amount |

---

## Key Principles (Read Before Starting)

**Use `mcp_microsoft_pla_browser_run_code` as the primary tool** — combine multiple actions in a single call for speed

**Avoid calling snapshot unnecessarily** — only snapshot when debugging or searching for element refs

**Key behaviour being tested**:
- `initiatePayment()` sets `sessionPayload.settle = true` when `config.auto_capture = true`
- Reepay settles the charge immediately on successful card payment
- Plugin receives `payment_captured` webhook → marks Medusa payment as captured
- **No Admin "Capture" button click is required** — if the order is Captured immediately after checkout, auto_capture is working

**Prerequisites**:
- Medusa Backend running at `http://localhost:9000`
- Medusa Storefront running at `http://localhost:8000`
- Frisbii Pay plugin configured and assigned to the region
- Reepay test account and API key (test mode) available

**Storefront form field order**:
- `input[placeholder=" "]` nth(0) = first_name
- `input[placeholder=" "]` nth(1) = last_name
- `input[placeholder=" "]` nth(2) = address_1
- `input[placeholder=" "]` nth(4) = postal_code
- `input[placeholder=" "]` nth(5) = city
- `select[name="shipping_address.country_code"]` = country
- `input[placeholder=" "]` nth(7) = email

**Reepay test card**:
- Card number: `4111 1111 1111 1111`
- Expiry: `01 / 30`
- CVV / CVC: `123`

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
    FRONTEND_URL: config.FRONTEND_URL,
    FRISBII_URL: config.FRISBII_URL,
    result: config.BACKEND_URL && config.FRONTEND_URL
      ? 'PASS: .env loaded successfully'
      : 'FAIL: Missing required env variables',
  })
}
```

> **Expected**: `result = "PASS: .env loaded successfully"`, `BACKEND_URL = "http://localhost:9000"`, `FRONTEND_URL = "http://localhost:8000"`

> ⚠️ **Note**: Always run Setup-Step 1 first — all subsequent steps read values from `window.__testConfig__`

---

## AC1 — Set Auto Capture = true in Admin Settings

### AC1-Step 1 — Login Admin

```js
// run_code:
async (page) => {
  const cfg = await page.evaluate(() => window.__testConfig__)
  await page.goto(cfg.BACKEND_URL + '/app')
  await page.waitForTimeout(1500)
  await page.locator('input[name="email"]').fill(cfg.BACKEND_USERNAME)
  await page.locator('input[name="password"]').fill(cfg.BACKEND_PASSWORD)
  await page.getByRole('button', { name: /Continue with Email|Sign in|Login/i }).click()
  await page.waitForURL('**/app/**', { timeout: 10000 })
  return page.url()
}
```

> Verify URL redirects to `/app/` successfully

---

### AC1-Step 2 — Open Frisbii Settings and Enable Auto Capture

```js
// run_code:
async (page) => {
  const cfg = await page.evaluate(() => window.__testConfig__)
  await page.goto(cfg.BACKEND_URL + '/app/settings/frisbii')
  await page.waitForTimeout(2000)

  const pageText = await page.locator('body').textContent() || ''
  const hasSettings = pageText.includes('Frisbii') || pageText.includes('API')
  if (!hasSettings) return 'ERROR: Frisbii Settings page not loaded'

  // Find "Auto Capture" / "Automatisk hævning" toggle
  const toggleLabel = page.locator('label').filter({ hasText: /Auto Capture|Automatisk hævning/i })
  const labelCount = await toggleLabel.count()
  if (labelCount === 0) return 'ERROR: "Auto Capture" toggle not found on page'

  const parentDiv = toggleLabel.first().locator('xpath=ancestor::div[.//button[@role="switch"]][1]')
  const toggle = parentDiv.locator('button[role="switch"]').first()
  const currentState = await toggle.getAttribute('aria-checked').catch(() => 'unknown')

  // Turn on if currently off
  if (currentState !== 'true') {
    await toggle.click()
    await page.waitForTimeout(500)
  }

  const newState = await toggle.getAttribute('aria-checked').catch(() => 'unknown')
  return JSON.stringify({
    toggleFound: true,
    stateBefore: currentState,
    stateAfter: newState,
    result: newState === 'true'
      ? 'PASS: Auto Capture is ON (true)'
      : 'FAIL: Toggle did not turn ON',
  })
}
```

> **Expected**: `stateAfter = "true"` and `result = "PASS: Auto Capture is ON (true)"`

---

### AC1-Step 3 — Save Configuration and Verify

```js
// run_code:
async (page) => {
  await page.getByRole('button', { name: /Save Configuration|Gem konfiguration/i }).click()
  await page.waitForTimeout(2500)

  const toast = await page.locator('[data-sonner-toast], [role="status"]').first().textContent().catch(() => '')

  // Reload and verify value persists
  await page.reload()
  await page.waitForTimeout(2000)

  const labels = await page.locator('label').allTextContents()
  const acLabelIdx = labels.findIndex(l => /Auto Capture|Automatisk hævning/i.test(l))
  const switches = page.locator('button[role="switch"]')
  const switchCount = await switches.count()
  const savedState = acLabelIdx >= 0 && switchCount > acLabelIdx
    ? await switches.nth(acLabelIdx).getAttribute('aria-checked').catch(() => 'unknown')
    : 'check-manually'

  // Wait for config cache to expire (30 s) before starting checkout in AC2
  await page.waitForTimeout(32000)

  return JSON.stringify({
    toast: toast?.trim(),
    savedState,
    result: (toast?.includes('saved') || toast?.includes('gemt')) && savedState === 'true'
      ? 'PASS: Auto Capture = true saved — config cache expired, ready for AC2'
      : 'CHECK: Verify toggle state manually after reload',
  })
}
```

> **Expected**: `toast` contains "saved" or "gemt", `savedState = "true"`

---

## AC2 — Complete Checkout Through Reepay (Card + 3DS)

### AC2-Step 1 — Add Product and Fill Address

```js
// run_code:
async (page) => {
  const cfg = await page.evaluate(() => window.__testConfig__)

  // Add Medusa T-Shirt (Black / S) to cart
  await page.goto(cfg.FRONTEND_URL + '/dk/products/t-shirt')
  await page.waitForTimeout(1500)

  const colorBtns = page.locator('button[data-testid="option-button"]').filter({ hasText: 'Black' })
  if (await colorBtns.count() > 0) await colorBtns.first().click()
  await page.waitForTimeout(300)

  const sizeBtns = page.locator('button[data-testid="option-button"]').filter({ hasText: /^S$/ })
  if (await sizeBtns.count() > 0) {
    await sizeBtns.first().click()
  } else {
    // Fallback: pick any enabled size option
    const anySize = page.locator('button[data-testid="option-button"]:not([disabled])').first()
    if (await anySize.count() > 0) await anySize.click()
  }
  await page.waitForTimeout(300)

  const addBtn = page.locator('button[data-testid="add-product-button"]')
  if (await addBtn.isDisabled()) return 'ERROR: Add-to-cart button disabled — verify product options selected'
  await addBtn.click()
  await page.waitForTimeout(1500)

  // Navigate to checkout address step
  await page.goto(cfg.FRONTEND_URL + '/dk/checkout?step=address')
  await page.waitForTimeout(1500)

  const inputs = page.locator('input[placeholder=" "]')
  await inputs.nth(0).fill('Test')
  await inputs.nth(1).fill('AutoCapture')
  await inputs.nth(2).fill('Testgade 1')
  await inputs.nth(4).fill('2100')
  await inputs.nth(5).fill('Copenhagen')

  const countrySelect = page.locator('select[name="shipping_address.country_code"]')
  if (await countrySelect.count() > 0) await countrySelect.selectOption('dk')

  await inputs.nth(7).fill('test-autocapture@example.com')
  await page.waitForTimeout(500)

  await page.locator('button[data-testid="submit-address-button"]').click()
  await page.waitForTimeout(2000)

  return `Address step done — URL: ${page.url()}`
}
```

> Verify navigation reaches the delivery/shipping step

---

### AC2-Step 2 — Select Shipping and Navigate to Payment Step

```js
// run_code:
async (page) => {
  const shippingOption = page.getByText('Standard Shipping').first()
  await shippingOption.click()
  await page.waitForTimeout(500)

  const btn = page.locator('button[data-testid="submit-delivery-option-button"]')
  await btn.waitFor({ state: 'visible', timeout: 5000 })
  await btn.click()
  await page.waitForTimeout(2000)

  const currentUrl = page.url()
  const isPaymentStep = currentUrl.includes('payment') || currentUrl.includes('review')

  return JSON.stringify({
    url: currentUrl,
    isPaymentStep,
    result: isPaymentStep ? 'PASS: Reached payment step' : 'CHECK: May need additional steps',
  })
}
```

---

### AC2-Step 3 — Select Frisbii Pay and Place Order

```js
// run_code:
async (page) => {
  await page.waitForTimeout(1500)

  // Select Frisbii Payment
  const frisbiiRow = page.locator('div').filter({ hasText: /^Frisbii Payment$/ }).first()
  const found = await frisbiiRow.isVisible().catch(() => false)
  if (!found) {
    const paymentText = await page.locator('body').textContent() || ''
    return JSON.stringify({ error: 'Frisbii Payment not found', bodySnippet: paymentText.slice(0, 300) })
  }
  await frisbiiRow.click()
  await page.waitForTimeout(1000)

  // Continue to review
  await page.locator('button[data-testid="submit-payment-button"]').click()
  await page.waitForTimeout(2000)

  // Place Order
  const placeOrderBtn = page.locator('button[data-testid="submit-order-button"]')
  if (!await placeOrderBtn.isVisible().catch(() => false)) return 'ERROR: Place order button not found'
  await placeOrderBtn.click()
  await page.waitForTimeout(6000)

  const currentUrl = page.url()
  const isReepayCheckout = currentUrl.includes('checkout.reepay') || currentUrl.includes('billwerk')

  return JSON.stringify({
    currentUrl,
    isReepayCheckout,
    result: isReepayCheckout
      ? 'PASS: Redirected to Reepay checkout'
      : 'CHECK: Verify redirect manually',
  })
}
```

> **Expected**: `isReepayCheckout = true` — browser is on `checkout.reepay.com` or Billwerk+ checkout

---

### AC2-Step 4 — Enter Test Card Details in Reepay Checkout

```js
// run_code:
async (page) => {
  const currentUrl = page.url()
  if (!currentUrl.includes('checkout.reepay') && !currentUrl.includes('billwerk')) {
    return `ERROR: Not on Reepay checkout — URL: ${currentUrl}`
  }

  await page.waitForTimeout(3000)

  // Reepay card fields are inside iframes (PCI compliance).
  // Approach: find each field iframe by trying common selectors inside each frame.
  const TEST_CARD   = '4111111111111111'
  const TEST_EXPIRY = '0130'
  const TEST_CVV    = '123'

  let filled = { card: false, expiry: false, cvv: false }

  const frames = page.frames()
  for (const frame of frames) {
    try {
      // Card number
      const cardSelectors = [
        'input[autocomplete="cc-number"]',
        'input[data-testid="card-number"]',
        'input[placeholder*="1234" i]',
        'input[placeholder*="card" i]',
        'input[name="cardnumber"]',
        '#cardnumber',
      ]
      for (const sel of cardSelectors) {
        const el = frame.locator(sel)
        if (!filled.card && await el.isVisible({ timeout: 500 }).catch(() => false)) {
          await el.fill(TEST_CARD)
          filled.card = true
          break
        }
      }

      // Expiry
      const expirySelectors = [
        'input[autocomplete="cc-exp"]',
        'input[placeholder*="MM" i]',
        'input[placeholder*="expiry" i]',
        'input[name="expiry"]',
        '#expiry',
      ]
      for (const sel of expirySelectors) {
        const el = frame.locator(sel)
        if (!filled.expiry && await el.isVisible({ timeout: 500 }).catch(() => false)) {
          await el.fill(TEST_EXPIRY)
          filled.expiry = true
          break
        }
      }

      // CVV
      const cvvSelectors = [
        'input[autocomplete="cc-csc"]',
        'input[placeholder*="CVV" i]',
        'input[placeholder*="CVC" i]',
        'input[placeholder*="security" i]',
        'input[name="cvv"]',
        '#cvv',
      ]
      for (const sel of cvvSelectors) {
        const el = frame.locator(sel)
        if (!filled.cvv && await el.isVisible({ timeout: 500 }).catch(() => false)) {
          await el.fill(TEST_CVV)
          filled.cvv = true
          break
        }
      }
    } catch {}
  }

  // Also try direct on the main page (some Reepay versions render without inner iframes)
  if (!filled.card) {
    const directCard = page.locator('input[autocomplete="cc-number"], input[name="cardnumber"], input[placeholder*="1234" i]').first()
    if (await directCard.isVisible({ timeout: 1000 }).catch(() => false)) {
      await directCard.fill(TEST_CARD)
      filled.card = true
    }
  }
  if (!filled.expiry) {
    const directExp = page.locator('input[autocomplete="cc-exp"], input[name="expiry"]').first()
    if (await directExp.isVisible({ timeout: 1000 }).catch(() => false)) {
      await directExp.fill(TEST_EXPIRY)
      filled.expiry = true
    }
  }
  if (!filled.cvv) {
    const directCvv = page.locator('input[autocomplete="cc-csc"], input[name="cvv"]').first()
    if (await directCvv.isVisible({ timeout: 1000 }).catch(() => false)) {
      await directCvv.fill(TEST_CVV)
      filled.cvv = true
    }
  }

  return JSON.stringify({
    filled,
    result: filled.card
      ? 'PASS: Card details filled — proceed to click Pay button'
      : 'NOTE: Card fields not found automatically — fill card details manually in Reepay checkout, then continue',
  })
}
```

> **Expected**: `filled.card = true` — card number entered
>
> ⚠️ **If card fields are not found**: fill card details manually in the browser (`4111 1111 1111 1111`, `01/30`, `123`), then proceed to AC2-Step 5

---

### AC2-Step 5 — Click Pay Button in Reepay Checkout

```js
// run_code:
async (page) => {
  await page.waitForTimeout(1000)

  // Reepay pay button — try multiple labels
  const payBtnSelectors = [
    'button[type="submit"]',
    'button:has-text("Pay")',
    'button:has-text("Betal")',
    'button:has-text("Continue")',
    'button:has-text("Confirm")',
    '[data-testid="pay-button"]',
  ]

  let clicked = false
  for (const sel of payBtnSelectors) {
    const btn = page.locator(sel).first()
    const visible = await btn.isVisible({ timeout: 1000 }).catch(() => false)
    const enabled = visible && await btn.isEnabled({ timeout: 500 }).catch(() => false)
    if (visible && enabled) {
      await btn.click()
      clicked = true
      break
    }
  }

  // Also check inside iframes
  if (!clicked) {
    for (const frame of page.frames()) {
      for (const sel of payBtnSelectors) {
        try {
          const btn = frame.locator(sel).first()
          if (await btn.isEnabled({ timeout: 500 }).catch(() => false)) {
            await btn.click()
            clicked = true
            break
          }
        } catch {}
      }
      if (clicked) break
    }
  }

  await page.waitForTimeout(5000)
  const currentUrl = page.url()

  return JSON.stringify({
    clicked,
    currentUrl,
    is3DSChallenge: currentUrl.includes('3dsecure') || currentUrl.includes('acs'),
    isBackAtStorefront: currentUrl.includes('localhost:8000'),
    result: clicked
      ? currentUrl.includes('3dsecure') || currentUrl.includes('acs')
        ? 'PASS: Pay clicked — 3DS challenge page loaded, proceed to AC2-Step 6'
        : currentUrl.includes('localhost:8000')
          ? 'PASS: Payment completed without 3DS — back at storefront'
          : 'CHECK: Verify current page manually'
      : 'NOTE: Pay button not found — click Pay manually, then check if 3DS challenge appears',
  })
}
```

> **Expected**: Either `is3DSChallenge = true` (continue to AC2-Step 6) or `isBackAtStorefront = true` (skip to AC3)

---

### AC2-Step 6 — Handle 3DS Challenge (Pass)

```js
// run_code:
async (page) => {
  const currentUrl = page.url()
  const has3DS = currentUrl.includes('3dsecure') || currentUrl.includes('acs')

  // If already back at storefront, skip
  if (currentUrl.includes('localhost:8000')) {
    return JSON.stringify({ skipped: true, reason: 'No 3DS challenge — already back at storefront', url: currentUrl })
  }

  // The 3DS challenge page may be in an iframe on the Reepay checkout page,
  // or the browser may have navigated directly to acs145.sandbox.3dsecure.io
  await page.waitForTimeout(2000)

  // Strategy 1: Look for "Pass challenge" button directly on the page
  const passBtnDirect = page.locator('button, input[type="submit"], a').filter({ hasText: /Pass challenge|Pass|Submit/i }).first()
  if (await passBtnDirect.isVisible({ timeout: 2000 }).catch(() => false)) {
    await passBtnDirect.click()
    await page.waitForTimeout(5000)
    return JSON.stringify({
      method: 'direct',
      urlAfter: page.url(),
      result: 'PASS: Clicked "Pass challenge" — waiting for redirect',
    })
  }

  // Strategy 2: Look inside iframes for the 3DS challenge
  for (const frame of page.frames()) {
    try {
      const frameUrl = frame.url()
      const is3DSFrame = frameUrl.includes('3dsecure') || frameUrl.includes('acs') || frameUrl.includes('challenge')
      if (is3DSFrame || has3DS) {
        const passBtn = frame.locator('button, input[type="submit"], a').filter({ hasText: /Pass challenge|Pass|Submit/i }).first()
        if (await passBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await passBtn.click()
          await page.waitForTimeout(5000)
          return JSON.stringify({
            method: 'iframe',
            frameUrl,
            urlAfter: page.url(),
            result: 'PASS: Clicked "Pass challenge" inside 3DS iframe',
          })
        }
      }
    } catch {}
  }

  // Strategy 3: Take screenshot to inspect manually
  await page.screenshot({ path: 'debug-3ds-challenge.png' }).catch(() => {})

  return JSON.stringify({
    currentUrl,
    has3DSPage: has3DS,
    result: 'NOTE: "Pass challenge" button not found automatically — click it manually in the browser. The 3DS page should have "Pass challenge" and "Fail challenge" buttons.',
    frames: page.frames().map(f => f.url()).filter(u => u.startsWith('http')),
  })
}
```

> **Expected**: `result` includes "PASS: Clicked 'Pass challenge'"
>
> ⚠️ **If not found automatically**: Look for the 3DS challenge iframe (URL: `acs145.sandbox.3dsecure.io`) and click **"Pass challenge"** manually. Then continue to AC2-Step 7.

---

### AC2-Step 7 — Verify Return to Storefront (Payment Accepted)

```js
// run_code:
async (page) => {
  // Wait for redirect back to storefront after 3DS pass
  await page.waitForTimeout(5000)

  let currentUrl = page.url()

  // If still on 3DS / Reepay page, wait longer
  if (!currentUrl.includes('localhost:8000') && !currentUrl.includes('confirmed')) {
    await page.waitForTimeout(8000)
    currentUrl = page.url()
  }

  const isStorefront = currentUrl.includes('localhost:8000')
  const isConfirmed  = currentUrl.includes('confirmed') || currentUrl.includes('order')

  // Store the current URL for AC3 (Medusa order lookup)
  await page.evaluate((url) => { window.__postPaymentUrl__ = url }, currentUrl)

  return JSON.stringify({
    currentUrl,
    isStorefront,
    isConfirmed,
    result: isStorefront
      ? isConfirmed
        ? 'PASS: Back at storefront on order confirmation page — payment completed'
        : 'PASS: Back at storefront — navigate to Admin to verify auto-capture'
      : 'CHECK: Not yet back at storefront — verify redirect manually then continue to AC3',
  })
}
```

> **Expected**: `isStorefront = true`, order confirmation page reached

---

## AC3 — Verify Order is Automatically Captured in Medusa Admin

The core verification for auto_capture. No Admin "Capture" button is clicked — the order should already be captured.

### AC3-Step 1 — Navigate to Latest Order in Admin

```js
// run_code:
async (page) => {
  const cfg = await page.evaluate(() => window.__testConfig__)

  await page.goto(cfg.BACKEND_URL + '/app/orders')
  await page.waitForTimeout(3000)

  const firstRow = page.locator('tbody tr').first()
  const hasRows = await firstRow.isVisible().catch(() => false)
  if (!hasRows) return 'ERROR: No orders found'

  await firstRow.click()
  await page.waitForURL('**/app/orders/**', { timeout: 8000 })
  await page.waitForTimeout(2500)

  const orderId = page.url().split('/').pop()
  const bodyText = await page.locator('body').textContent() || ''
  const handleMatch = bodyText.match(/cart-\d+/)
  const chargeHandle = handleMatch ? handleMatch[0] : null

  await page.evaluate((id) => { window.__testOrderId__ = id }, orderId)
  await page.evaluate((h)  => { window.__chargeHandle__ = h }, chargeHandle)

  return JSON.stringify({
    orderId,
    chargeHandle,
    orderPageUrl: page.url(),
    result: orderId ? 'PASS: Order detail page loaded' : 'FAIL: Order ID not found',
  })
}
```

> **Expected**: `orderId` and `chargeHandle` have values

---

### AC3-Step 2 — Verify Payment is Captured (No Manual Action Taken)

```js
// run_code:
async (page) => {
  // Should be on Order detail page
  const bodyText = await page.locator('body').textContent() || ''

  // Payment capture status signals in Medusa Admin UI
  const captureSignals = {
    // Medusa Admin shows "Paid" badge or "Captured" label on captured orders
    hasPaidBadge:      /\bPaid\b|\bBetalt\b/i.test(bodyText),
    // The payment collection section may show "Captured"
    hasCapturedText:   /\bCaptured\b|\bAfregnet\b/i.test(bodyText),
    // Frisbii Invoice widget shows "Settled" for auto-captured payments
    hasSettledWidget:  /\bSettled\b|\bAfviklet\b/i.test(bodyText),
    // Should NOT see a prominent "Capture" action button (payment is already done)
    noCaptureButton:   !/Capture payment|Hæv betaling/i.test(bodyText),
    // Invoice handle present
    hasChargeHandle:   /cart-\d+/.test(bodyText),
  }

  // Count how many capture signals are positive
  const positiveSignals = Object.entries(captureSignals).filter(([, v]) => v).map(([k]) => k)
  const negativeSignals = Object.entries(captureSignals).filter(([, v]) => !v).map(([k]) => k)

  const isCaptureLikely = captureSignals.hasPaidBadge || captureSignals.hasCapturedText || captureSignals.hasSettledWidget

  return JSON.stringify({
    captureSignals,
    positiveSignals,
    negativeSignals,
    result: isCaptureLikely
      ? 'PASS: Order shows captured/settled state — auto_capture = true is working correctly'
      : negativeSignals.length <= 2
        ? 'PARTIAL: Some signals missing — check widget manually, may need a moment for webhooks to process'
        : 'CHECK: Payment may still be processing — wait 5-10 s and re-run, or verify widget manually',
  })
}
```

> **Expected**:
> - `captureSignals.hasPaidBadge = true` OR `captureSignals.hasCapturedText = true` OR `captureSignals.hasSettledWidget = true`
> - `captureSignals.noCaptureButton = true` — no "Capture payment" button visible (already captured)
> - `result = "PASS: Order shows captured/settled state..."`
>
> ⚠️ **Webhook processing may take a few seconds** — if PARTIAL, wait 10 s and re-run this step before concluding a failure

---

### AC3-Step 3 — Verify Payment Capture via Admin API

```js
// run_code:
async (page) => {
  const cfg  = await page.evaluate(() => window.__testConfig__)
  const orderId = await page.evaluate(() => window.__testOrderId__)
  if (!orderId) return 'ERROR: Order ID not set — run AC3-Step 1 first'

  // Call Frisbii payment-status API to get Reepay charge state
  const res = await page.evaluate(async ({ backendUrl, oId }) => {
    try {
      const r = await fetch(`${backendUrl}/admin/frisbii/payment-status/${oId}`, {
        credentials: 'include',
      })
      if (!r.ok) return { error: `HTTP ${r.status}` }
      return r.json()
    } catch (e) {
      return { error: String(e) }
    }
  }, { backendUrl: cfg.BACKEND_URL, oId: orderId })

  const chargeState = res?.status?.state || res?.state || 'unknown'
  const isSettled   = /settled|captured/i.test(chargeState)

  return JSON.stringify({
    orderId,
    apiResponse: res,
    chargeState,
    isSettled,
    result: isSettled
      ? `PASS: Reepay charge state = "${chargeState}" — auto_capture confirmed`
      : chargeState !== 'unknown'
        ? `CHECK: Charge state = "${chargeState}" — expected "settled"`
        : 'NOTE: Status API may require authentication — verify in AC4 Invoice widget instead',
  })
}
```

> **Expected**: `chargeState = "settled"` and `isSettled = true`

---

## AC4 — Frisbii Invoice Widget Shows Settled State

### AC4-Step 1 — Verify Invoice Widget on Order Detail Page

```js
// run_code:
async (page) => {
  // Should already be on Order detail page (from AC3)
  const bodyText = await page.locator('body').textContent() || ''

  const widgetChecks = {
    hasInvoiceHandle:   /cart-\d+/.test(bodyText),
    hasSettledState:    /\bSettled\b|\bAfviklet\b/i.test(bodyText),
    hasPaymentMethod:   /XXXX|card|visa|mastercard/i.test(bodyText),
    hasTotalSettled:    /Total Settled|Samlet afregnet/i.test(bodyText),
    hasSeeInvoiceLink:  /See Invoice|Se faktura/i.test(bodyText),
    // Authorized is OK to see alongside Settled (it was authorized then settled)
    // But the PRIMARY state label should be Settled, not just Authorized
    notOnlyAuthorized:  !/\bAuthorized\b|\bAutoriseret\b/i.test(bodyText) ||
                         /\bSettled\b|\bAfviklet\b/i.test(bodyText),
  }

  const passed = Object.entries(widgetChecks).filter(([, v]) =>  v).map(([k]) => k)
  const failed = Object.entries(widgetChecks).filter(([, v]) => !v).map(([k]) => k)

  return JSON.stringify({
    widgetChecks,
    passed,
    failed,
    result: widgetChecks.hasInvoiceHandle && widgetChecks.hasSettledState
      ? 'PASS: Invoice widget shows Settled state — auto_capture confirmed in widget'
      : widgetChecks.hasInvoiceHandle
        ? 'PARTIAL: Widget visible but Settled state not detected — webhooks may still be processing'
        : 'FAIL: Invoice widget not loaded — check Frisbii widget is rendered on this order',
  })
}
```

> **Expected**:
> - `widgetChecks.hasInvoiceHandle = true`
> - `widgetChecks.hasSettledState = true` — invoice shows "Settled" (green), **not only "Authorized"** (orange)
>
> Take a screenshot of the Order detail page showing the Invoice widget in Settled state

---

## AC5 — Verify Billwerk+ Invoice Shows Settled

### AC5-Step 1 — Click "See Invoice" to Open Billwerk+

```js
// run_code:
async (page) => {
  const bodyText = await page.locator('body').textContent() || ''
  const handleMatch = bodyText.match(/cart-\d+/)
  const chargeHandle = handleMatch ? handleMatch[0] : null
  if (!chargeHandle) return 'ERROR: Charge handle not found — ensure you are on order detail page with Frisbii widget'

  const seeInvoiceBtn = page.locator('a, button').filter({ hasText: /See invoice|Se faktura/i }).first()
  if (!await seeInvoiceBtn.isVisible().catch(() => false)) return 'ERROR: "See invoice" button not found'

  const newTabPromise = page.context().waitForEvent('page', { timeout: 8000 }).catch(() => null)
  await seeInvoiceBtn.click()
  const newTab = await newTabPromise
  await page.waitForTimeout(3000)

  const activePage = newTab || page
  const invoiceUrl = activePage.url()

  return JSON.stringify({
    chargeHandle,
    invoiceUrl,
    openedNewTab: !!newTab,
    expectedUrl: `https://admin.billwerk.plus/#/rp/payments/invoices/invoice/${chargeHandle}`,
    result: invoiceUrl.includes('billwerk') || invoiceUrl.includes('reepay')
      ? 'PASS: Billwerk+ invoice page opened'
      : 'CHECK: Verify URL — expected admin.billwerk.plus',
  })
}
```

> **Expected**: `openedNewTab = true`, `invoiceUrl` contains `billwerk` and `chargeHandle`

---

### AC5-Step 2 — Login Billwerk+ (if needed)

```js
// run_code:
async (page) => {
  const cfg = await page.evaluate(() => window.__testConfig__)

  const pages = page.context().pages()
  const activePage = pages[pages.length - 1]
  await activePage.waitForTimeout(2000)

  let currentUrl = activePage.url()

  if (!currentUrl.includes('billwerk') && !currentUrl.includes('reepay')) {
    const emailInput = activePage.locator('input[type="email"], input[name="email"]').first()
    const hasInput = await emailInput.isVisible().catch(() => false)
    if (hasInput) {
      await emailInput.fill(cfg.FRISBII_USERNAME)
      await activePage.locator('input[type="password"]').fill(cfg.FRISBII_PASSWORD)
      await activePage.getByRole('button', { name: /Sign in|Login|Log in/i }).click()
      await activePage.waitForTimeout(3000)
      currentUrl = activePage.url()
    }
  }

  const pageText = await activePage.locator('body').textContent().catch(() => '')
  return JSON.stringify({
    currentUrl,
    loggedIn: currentUrl.includes('billwerk'),
    snippet: pageText.slice(0, 200),
    result: currentUrl.includes('billwerk')
      ? 'PASS: On Billwerk+ invoice page'
      : 'NOTE: Manual login may be required at admin.billwerk.plus',
  })
}
```

---

### AC5-Step 3 — Verify Invoice is Settled on Billwerk+

```js
// run_code:
async (page) => {
  const pages = page.context().pages()
  const activePage = pages[pages.length - 1]
  await activePage.waitForTimeout(1500)

  const bodyText = await activePage.locator('body').textContent() || ''
  const currentUrl = activePage.url()

  const invoiceChecks = {
    // Invoice state must be "Settled" — not just "Authorized"
    isSettled:        /\bSettled\b|\bAfviklet\b|\bsettled\b/i.test(bodyText),
    // Should NOT show only "Authorized" as the final state
    notOnlyAuthorized: !/^Authorized$/im.test(bodyText.trim()),
    // Amount figures present
    hasAmount:        /€\s*[\d.,]+|[\d.,]+\s*EUR/i.test(bodyText),
  }

  const amountMatches = bodyText.match(/€\s*[\d.,]+|[\d.,]+\s*EUR/g) || []

  return JSON.stringify({
    currentUrl,
    invoiceChecks,
    amountsFound: amountMatches.slice(0, 5),
    result: invoiceChecks.isSettled
      ? 'PASS: Billwerk+ invoice state = Settled — auto_capture = true confirmed end-to-end'
      : 'FAIL: Invoice does not show Settled state — auto_capture may not be working',
  })
}
```

> **Expected**:
> - ✅ `invoiceChecks.isSettled = true` — invoice state shows "Settled"
> - ✅ `invoiceChecks.hasAmount = true` — correct amount displayed
> - ✅ `result = "PASS: Billwerk+ invoice state = Settled"`
>
> Take a screenshot of the Billwerk+ invoice page as evidence

---

## Acceptance Criteria Summary

| AC | Test | Expected Result |
|----|------|----------------|
| AC1 | Toggle Auto Capture = ON and Save | Toggle `aria-checked = "true"`, toast = saved, persists after reload |
| AC2 | Full checkout: storefront → Frisbii → Reepay card entry → 3DS pass | Order created, back at storefront |
| AC3 | Medusa Admin order — no manual Capture needed | Payment shows Captured/Paid automatically |
| AC4 | Frisbii Invoice widget | Shows **Settled** state (green), not only Authorized (orange) |
| AC5 | Billwerk+ invoice (via "See invoice") | Invoice state = **Settled** with correct amount |

> **If all ACs pass** → `auto_capture = true` works end-to-end:
> - Reepay session created with `settle: true`
> - Payment settled immediately by Reepay
> - Webhook triggers capture in Medusa
> - No manual Admin action required

> **After test, restore setting**: Go to Admin → Settings → Frisbii Pay → set **Auto Capture = OFF** and save, so other tests (e.g. `send_order_lines`) can test manual capture independently.
