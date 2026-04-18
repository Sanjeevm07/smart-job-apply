const puppeteer = require('puppeteer');
const path      = require('path');
const fs        = require('fs');

// Ensure screenshots directory exists
const SCREENSHOT_DIR = path.join(__dirname, '../../screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

// ── Field selectors to try (ordered by most common first) ────────────────────
const FIELD_SELECTORS = {
  name:  ['input[name="name"]', 'input[name="fullName"]', 'input[placeholder*="name" i]', '#applicant-name', '#name'],
  email: ['input[name="email"]', 'input[type="email"]',  '#email', '#applicant-email'],
  phone: ['input[name="phone"]', 'input[name="mobile"]', 'input[type="tel"]', '#phone', '#mobile'],
  resume:['input[type="file"][name*="resume" i]', 'input[type="file"][name*="cv" i]', 'input[type="file"]'],
  submit:['button[type="submit"]', 'input[type="submit"]', 'button:contains("Apply")', 'button:contains("Submit")', '.apply-btn'],
};

// Try multiple CSS selectors — return the first one that exists on the page
async function trySelectors(page, selectors) {
  for (const sel of selectors) {
    try {
      const el = await page.$(sel);
      if (el) return { el, selector: sel };
    } catch { /* try next */ }
  }
  return null;
}

// Safely type into a field if it exists
async function safeType(page, selectors, value) {
  if (!value) return false;
  const found = await trySelectors(page, selectors);
  if (!found) return false;
  await found.el.click({ clickCount: 3 });
  await found.el.type(String(value), { delay: 40 }); // human-speed typing
  return true;
}

// ── Main auto-apply function ──────────────────────────────────────────────────
async function applyToJob(jobUrl, userProfile) {
  const browser = await puppeteer.launch({
    headless: 'new',             // use new headless mode (less detectable)
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled', // avoid bot detection
    ],
  });

  const page = await browser.newPage();

  // Mimic a real browser
  await page.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'
  );
  await page.setViewport({ width: 1280, height: 800 });

  const screenshotName = `apply-${Date.now()}.png`;
  const screenshotPath = path.join(SCREENSHOT_DIR, screenshotName);

  try {
    console.log(`[autoApply] Navigating to: ${jobUrl}`);
    await page.goto(jobUrl, { waitUntil: 'networkidle2', timeout: 30000 });

    // Short pause to let JS-rendered forms appear
    await page.waitForTimeout(2000);

    // ── Fill in form fields ─────────────────────────────────────────────────
    await safeType(page, FIELD_SELECTORS.name,  userProfile.name);
    await safeType(page, FIELD_SELECTORS.email, userProfile.email);
    await safeType(page, FIELD_SELECTORS.phone, userProfile.phone);

    // ── Upload resume PDF if path exists ────────────────────────────────────
    if (userProfile.resumePath && fs.existsSync(userProfile.resumePath)) {
      const fileInput = await trySelectors(page, FIELD_SELECTORS.resume);
      if (fileInput) {
        await fileInput.el.uploadFile(userProfile.resumePath);
        console.log('[autoApply] Resume uploaded');
      }
    }

    // ── Take a before-submit screenshot ─────────────────────────────────────
    await page.screenshot({ path: screenshotPath, fullPage: false });

    // ── Click submit ─────────────────────────────────────────────────────────
    const submitBtn = await trySelectors(page, FIELD_SELECTORS.submit);
    if (submitBtn) {
      await submitBtn.el.click();
      await page.waitForTimeout(3000);
      // Screenshot after submission (confirmation page)
      await page.screenshot({ path: screenshotPath, fullPage: false });
      console.log(`[autoApply] Submitted → ${jobUrl}`);
    } else {
      console.warn('[autoApply] Submit button not found — form may require manual submission');
    }

    return { success: true, screenshot: screenshotPath };

  } catch (err) {
    console.error('[autoApply error]', err.message);

    // Still try to screenshot the error state
    try { await page.screenshot({ path: screenshotPath }); } catch { /* ignore */ }

    return { success: false, error: err.message, screenshot: screenshotPath };

  } finally {
    await browser.close();
  }
}

module.exports = { applyToJob };
