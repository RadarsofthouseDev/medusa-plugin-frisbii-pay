# Payment Setup Guide for Store Owners

## Complete Setup Instructions for Frisbii Payment

Follow this step-by-step guide to activate Frisbii Payment in your store.

## Phase 1: Prepare Your Reepay Account

### Step 1.1: Create a Reepay Account

1. Visit [reepay.com](https://reepay.com)
2. Click **"Get Started"** button
3. Fill in your information:
   - Business name
   - Business email
   - Business phone
4. Agree to terms and conditions
5. Click **"Create Account"**
6. Verify your email address
7. Log in to your new account

### Step 1.2: Complete Account Verification

1. Go to **Settings → Account**
2. Verify your:
   - business address
   - contact person
   - phone number
3. Upload business documents (may vary by country)
4. Wait for approval (usually 24-48 hours)
5. You'll receive a confirmation email

### Step 1.3: Set Up Your Bank Account

1. Go to **Settings → Bank Account**
2. Enter your bank details:
   - Account holder name
   - Account number (IBAN for Europe)
   - Routing number (for US)
   - Bank name and country
3. Save settings
4. Reepay will verify with a test deposit

**Note**: Funds from payments will go to this account

## Phase 2: Get Your API Credentials

### Step 2.1: Find Your API Keys

1. Log in to [Reepay Dashboard](https://dashboard.reepay.com)
2. Click your profile (top right corner)
3. Go to **Settings**
4. Click **API → API Keys**
5. Copy your **Private API Key**:

```
Test private key: priv_test_xxxxxxxxxxxxxxxx
Live private key: priv_xxxxxxxxxxxxxxxx
```

**⚠️ Important**:
- Keep your private API key secret — treat it like a password
- Copy the full key including the `priv_` prefix
- Reepay uses a single private key per mode (test or live), not a key+secret pair
- Never commit keys to version control or share them in emails

### Step 2.2: Configure Webhooks in Reepay

1. Still in **Settings → API**
2. Go to **Webhooks** tab
3. Click **"Create Webhook"** (or use the **Register Webhook** button in the Frisbii Pay settings page — see Phase 3)
4. Webhook URL: `https://your-store.com/wc-api/WC_Gateway_Reepay/`
5. Select the following events:
   - ☑ `invoice_authorized` (payment authorised by customer)
   - ☑ `invoice_settled` (payment captured/settled)
   - ☑ `invoice_refund` (refund processed)
   - ☑ `invoice_cancelled` (payment cancelled)
6. Copy the **Secure Key** — this is your Webhook Secret

**Example Webhook Secret**:
```
webhook_secret_xxxxxxxxxxxxxxxxxxxxx
```

**Note**: The Frisbii Pay settings page also contains a **Register Webhook** button that can register your webhook URL in Reepay automatically once your API key is saved.

### Step 2.3 Toggle Sandbox / Production Mode

**For Testing (Sandbox)**:
1. In dashboard, toggle **"Test Mode"** to ON
2. Use test API keys (starts with `rp_test_`)
3. Use test cards for payments

**For Live (Production)**:
1. Toggle **"Test Mode"** to OFF
2. Use live API keys (starts with `rp_live_`)
3. Real payments will be processed

## Phase 3: Configure in Your Store Admin

### Step 3.1: Access Store Admin

1. Log in to your Medusa store admin at: `https://your-store.com/app`
2. Go to **Settings** (bottom of the left sidebar)
3. Scroll down to find **Frisbii Pay**
4. Click **Frisbii Pay** to open the plugin configuration page

### Step 3.2: Enter Credentials

The settings page has an **API & Connection** section at the top:

1. Set **API Mode** to **Test** (while getting started)
2. Paste your **Test API Key** from Step 2.1:
   ```
   priv_test_xxxxxxxxxxxxxxxx
   ```
3. Paste your **Live API Key** (you can fill this in now or later):
   ```
   priv_xxxxxxxxxxxxxxxx
   ```
4. In **Payment Display**, toggle **Enabled** to ON
5. Click **Save Configuration**

> The **Webhook Secret** field is not yet available in the settings UI. To use webhook signature verification, contact your developer to configure it directly in the database or wait for a future plugin release.

### Step 3.3: Test Connection

1. Click **"Verify Connection"** button
2. System will test API credentials
3. If successful, you'll see: ✅ **Connection Successful**
4. If failed, check:
   - API Key is copied correctly
   - API Secret is copied correctly
   - No extra spaces

## Phase 4: Test Payment Processing

### Step 4.1: Create Test Order

1. In your store **Admin Dashboard**
2. Create a new test order:
   - Add test product
   - Enter test customer email
   - Select payment method: **Frisbii Payment**
3. Proceed to checkout

### Step 4.2: Complete Test Payment

1. Customer arrives at Reepay checkout
2. Use test card: `4111 1111 1111 1111`
3. Enter any expiry date in future
4. Enter any 3-digit CVV
5. Click **"Pay Now"**

**Expected Result**:
- Payment completes on Reepay checkout page
- Customer is redirected back to your store
- Order is created and marked as **Payment Authorized**
- If **Auto Capture** is enabled: status shows **Settled** (green)
- If Auto Capture is disabled: status shows **Authorized** (orange) until you capture manually

### Step 4.3: Verify Payment Recorded

1. Go to **Orders** in the admin and open your test order
2. Look at the right sidebar — below the customer details you will see the **Frisbii Pay** card
3. The card shows:
   - Invoice handle (Reepay charge reference)
   - Status badge: **Authorized** (orange) or **Settled** (green)
   - Payment method with card logo and masked card number
   - Balance breakdown: Total Authorized, Total Settled, Total Refunded
   - Transaction history list
   - **See invoice** button (links to Reepay/Billwerk dashboard)
4. Verify the amounts and status match the test payment

## Phase 5: Switch to Production

### Step 5.1: Get Your Live Credentials

1. Log back into [Reepay Dashboard](https://dashboard.reepay.com)
2. Navigate to **Settings → API → API Keys**
3. Make sure you are viewing the **Live** (production) keys
4. Copy your live private key:
   ```
   priv_xxxxxxxxxxxxxxxx
   ```

### Step 5.2: Update Store Configuration

1. In the admin, go to **Settings → Frisbii Pay**
2. Paste the live key into **Live API Key**:
   ```
   priv_xxxxxxxxxxxxxxxx
   ```
3. Change **API Mode** from **Test** to **Live**
4. Click **Save Configuration**

> You do **not** replace the test key — both test and live keys are stored separately.
> Switching to live is simply a matter of changing **API Mode** to **Live**.

### Step 5.3: Verify Live Connection

1. Click **Test Connection** on the settings page
2. Confirm the badge shows a green **Connection Successful** result
3. Your store is now processing real payments!

## Phase 6: Configure Plugin Settings

### Step 6.1: Payment Display Options

In **Settings → Frisbii Pay**, under the **Payment Display** section:

| Setting | Options | Notes |
|---------|---------|-------|
| **Enabled** | On / Off | Must be On for checkout to show Frisbii Pay |
| **Title** | Text | Label shown at checkout (default: "Frisbii Pay") |
| **Display Type** | Redirect | Currently only **Redirect** is available |
| **Locale** | en\_GB, da\_DK | Language for the Reepay checkout page |

### Step 6.2: Payment Processing Options

In the **Payment Processing** section:

| Setting | Default | Purpose |
|---------|---------|---------|
| **Send Order Lines** | On | Sends cart line items to Reepay for the receipt |
| **Auto Capture** | Off | Automatically captures/settles payment on order placement |
| **Send Order Email** | On | Lets Frisbii handle the order confirmation email |

### Step 6.3: Auto-Cancel Settings

In the **Auto-Cancel** section:

| Setting | Default | Purpose |
|---------|---------|---------|
| **Auto Cancel Enabled** | Off | Cancel unpaid orders after a timeout |
| **Auto Cancel Timeout** | 30 minutes | How long to wait before cancelling an unpaid order |

### Step 6.4: Enable Frisbii Pay in Your Store Regions

Frisbii Pay must also be enabled per region in the standard Medusa settings:

1. Go to **Settings → Regions**
2. Select a region
3. Under **Payment Providers**, enable **frisbii-payment**
4. Repeat for each region where you want to accept Frisbii payments

## Phase 7: Final Checklist

### Before Launch, Verify:

- [ ] Reepay account created and verified
- [ ] Test private API key obtained (`priv_test_...`)
- [ ] Webhook URL configured in Reepay (`https://your-store.com/wc-api/WC_Gateway_Reepay/`)
- [ ] Correct webhook events selected (`invoice_authorized`, `invoice_settled`, `invoice_refund`, `invoice_cancelled`)
- [ ] Test API key saved in Frisbii Pay settings
- [ ] Test Connection shows green success badge
- [ ] Test payment completes and order shows Frisbii Pay widget in sidebar
- [ ] Live private API key obtained (`priv_...`)
- [ ] Live API key saved in Frisbii Pay settings
- [ ] API Mode switched to **Live** and connection verified
- [ ] Frisbii Pay enabled in all required store regions
- [ ] Bank account verified in Reepay

## Phase 8: Monitor Your Payments

### Check Payment Status on Orders

1. Open any order in the admin
2. Look at the **Frisbii Pay** card in the right sidebar
3. The card shows live payment data fetched from Reepay:
   - Current status (Authorized / Settled / Refunded / Cancelled)
   - Masked card number and card brand logo
   - Authorized, settled, and refunded amounts
   - Full transaction history
   - Link to the Reepay/Billwerk invoice

### View Debug Logs

1. In admin, go to **Settings → Frisbii Pay Log**
2. The log dashboard lists all log files by source and date
3. Click a file to view paginated, colour-coded log entries:
   - **Error** (red), **Warn** (yellow), **Debug** (blue), **Info** (default)
4. Webhook events, capture attempts, and cancel jobs are always logged
5. Reepay API request/response details are only logged when **Debug Mode** is enabled (toggle in **Settings → Frisbii Pay**)

### Daily Tasks

1. **Check Recent Orders**
   - Admin → Orders
   - Look for payment status badges in the Frisbii Pay sidebar card
   - Follow up on any orders showing **Authorized** (not yet settled) or **Failed**

2. **Monitor Failed Payments**
   - Orders with `failed` or `cancelled` status in the Frisbii Pay widget
   - Contact affected customers and offer an alternative payment method

3. **Check Webhook Logs**
   - Settings → Frisbii Pay Log → `frisbii-webhook` file
   - Confirm recent webhook events are being received and processed

### Weekly Tasks

1. **Review Payment Summary**
   - Revenue from Frisbii payments
   - Number of transactions
   - Failed vs successful rate

2. **Process Refunds**
   - Review refund requests
   - Issue approved refunds from the order page
   - Update customers on status

3. **Reconcile with Bank**
   - Verify settled funds
   - Check for discrepancies
   - Review transactions in detail

### Monthly Tasks

1. **Full Reconciliation**
   - Compare store orders with bank deposits
   - Identify any missing payments
   - Document discrepancies

2. **Security Review**
   - Ensure credentials not exposed
   - Check access logs
   - Verify webhook still working

3. **Generate Reports**
   - Export monthly transactions
   - Calculate fees and net revenue
   - Save for accounting

## Troubleshooting

### Payment Configuration Issues

**Problem**: "Connection Failed" message

**Solutions** (in order):
1. Re-copy the private API key from the Reepay dashboard (include the full `priv_test_...` or `priv_...` prefix)
2. Check that the key has no leading or trailing spaces
3. Confirm **API Mode** in the settings matches which key type you pasted (Test or Live)
4. Click **Save Configuration** after any change, then try **Test Connection** again
5. Contact Reepay support if still failing

**Problem**: Webhook events not reaching your store

**Solutions**:
1. Verify the webhook URL in Reepay matches your store: `https://your-store.com/wc-api/WC_Gateway_Reepay/`
2. Confirm the URL uses HTTPS (not HTTP)
3. Confirm the selected events include `invoice_authorized`, `invoice_settled`, `invoice_refund`, `invoice_cancelled`
4. Check the webhook log in admin: **Settings → Frisbii Pay Log** → `frisbii-webhook` file

### Payment Processing Issues

**Problem**: Customer clicks "Pay" but nothing happens

**Check**:
1. Reepay checkout page loads (in browser inspector)
2. Network requests completing (no 404 or 500 errors)
3. Browser console for JavaScript errors
4. Contact Reepay support with error message

**Problem**: Payment succeeds on Reepay but order status not updating

**Check**:
1. Wait 10–30 seconds and refresh the order page
2. Check webhook logs in admin: **Settings → Frisbii Pay Log** → `frisbii-webhook` file
3. Verify the webhook URL and event subscriptions in Reepay are correct
4. If the order widget shows **Authorized** but order appears unpaid, trigger manual capture from the order page

**Problem**: Different amount charged than displayed

**Check**:
1. Verify currency conversion (if applicable)
2. Ensure no double decimal on zero-decimal currencies (JPY, KRW)
3. Confirm tax/shipping included in final amount
4. Contact Reepay support with transaction ID

---

## Support & Help

### Get Help

**For payment processing**:
- Reepay: support@reepay.com
- Phone: Available in Reepay dashboard
- Chat: In-dashboard chat support

**For store configuration**:
- Your store admin/IT team
- Check [Installation Guide](./INSTALLATION.md)
- Review [API Reference](./API_REFERENCE.md)

### Documentation

- [User Guide](./USER_GUIDE.md) - How to manage payments
- [Troubleshooting Guide](./TROUBLESHOOTING.md) - Common issues
- [Reepay Docs](https://help.reepay.com) - Payment details
- [Medusa Docs](https://medusajs.com) - Store documentation

## Success Indicators

Your payment setup is working correctly when:

✅ Test payment completes on Reepay checkout
✅ Order appears in admin with the Frisbii Pay sidebar card
✅ Sidebar card shows status **Authorized** (orange) or **Settled** (green)
✅ Test Connection button returns a green success badge
✅ Webhook log (`frisbii-webhook`) shows received `invoice_authorized` events
✅ Refunds process successfully and status updates to **Refunded**
✅ Live API key saved and API Mode set to **Live** before going live

---

You're all set! 🎉

Your store is now ready to accept payments through Frisbii/Reepay. Monitor your payments daily and contact support if you encounter any issues.

**Congratulations on your new payment system!**
