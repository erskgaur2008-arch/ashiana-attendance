const { chromium, devices } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  const failures = [];
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(error.message));
  const pages = [
    ['/', 'Ashiana Public School'],
    ['/help-support.html', 'Help & Support'],
    ['/privacy-policy.html', 'Privacy Policy'],
    ['/terms-of-service.html', 'Terms of Service'],
    ['/404.html', 'Page Not Found'],
    ['/empty-state.html', 'No Records Available']
  ];

  for (const [url, titlePart] of pages) {
    const response = await page.goto('http://127.0.0.1:4173' + url, { waitUntil: 'domcontentloaded' });
    if (!response || !response.ok()) failures.push(url + ': HTTP response not OK');
    const title = await page.title();
    if (!title.includes(titlePart)) failures.push(url + ': unexpected title: ' + title);
    const meta = await page.locator('meta[name="description"]').getAttribute('content');
    if (!meta || !meta.trim()) failures.push(url + ': missing meta description');
    const icon = await page.locator('link[rel~="icon"]').getAttribute('href');
    if (!icon) failures.push(url + ': missing favicon reference');
    const refs = await page.locator('a[href], img[src], script[src], link[href]').evaluateAll(nodes => nodes.map(node => node.getAttribute('href') || node.getAttribute('src')).filter(value => value && (value.startsWith('./') || value.endsWith('.html') || value.endsWith('.svg'))));
    const broken = refs.filter(value => {
      const pathname = new URL(value, 'http://127.0.0.1:4173').pathname;
      const target = path.join(process.cwd(), decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
      return !fs.existsSync(target);
    });
    if (broken.length) failures.push(url + ': missing local references ' + broken.join(', '));
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    }));
    if (dimensions.page > dimensions.viewport + 1 || dimensions.body > dimensions.viewport + 1) {
      failures.push(url + ': horizontal overflow ' + JSON.stringify(dimensions));
    }
    if (url === '/') {
      const passkeyScript = await page.locator('script[src^="./portal-passkey-lock.js"]').getAttribute('src');
      if (!passkeyScript || !/[?&]v=\d+/.test(passkeyScript)) {
        failures.push('Login page: passkey script is missing a cache-busting version');
      }
      const serviceWorker = fs.readFileSync(path.join(process.cwd(), 'sw.js'), 'utf8');
      if (passkeyScript && !serviceWorker.includes(passkeyScript)) {
        failures.push('Service worker: app shell does not pre-cache the versioned passkey script');
      }
      const cacheVersion = Number(serviceWorker.match(/CACHE_NAME\s*=\s*["']ashiana-attendance-v(\d+)["']/)?.[1]);
      if (!Number.isFinite(cacheVersion) || cacheVersion <= 106) {
        failures.push('Service worker: app shell cache was not invalidated for the passkey fix');
      }

      await page.evaluate(() => {
        const probe = document.createElement('span');
        document.body.appendChild(probe);
        probe.remove();
      });
      await page.waitForTimeout(0);
      if (runtimeErrors.some(message => message.includes('Assignment to constant variable'))) {
        failures.push('Login page: document mutation caused a runtime exception');
      }
    }
  }

  await page.goto('http://127.0.0.1:4173/help-support.html', { waitUntil: 'domcontentloaded' });
  const menu = page.locator('details.mobile-nav');
  if (!(await menu.count())) failures.push('Help page: mobile navigation menu missing');
  else {
    await menu.locator('summary').click();
    if (!(await menu.locator('.menu-links a').first().isVisible())) failures.push('Help page: mobile menu did not open');
  }

  for (const [role, expected] of [
    ['admin', 'Administrator Login'],
    ['teacher', 'Teacher Login'],
    ['staff', 'Staff Login'],
    ['student', 'Student Login']
  ]) {
    await page.goto('http://127.0.0.1:4173/?login=' + role, { waitUntil: 'domcontentloaded' });
    if (!(await page.title()).includes(expected)) failures.push('Role route ' + role + ': incorrect page title');
  }

  await page.goto('http://127.0.0.1:4173/?login=admin', { waitUntil: 'domcontentloaded' });
  await page.locator('#admin-portal-view').evaluate(root => root.classList.remove('hidden'));
  await page.locator('#admin-menu-open').click();
  if (!(await page.locator('#admin-side-menu').evaluate(menu => menu.classList.contains('is-open')))) {
    failures.push('Admin dashboard: navigation menu did not open after a click');
  }
  await page.locator('#admin-side-menu').evaluate(menu =>
    Promise.all(menu.getAnimations().map(animation => animation.finished))
  );
  await page.locator('#admin-side-menu-close').click();
  if (await page.locator('#admin-side-menu').evaluate(menu => menu.classList.contains('is-open'))) {
    failures.push('Admin dashboard: navigation menu did not close after a click');
  }
  if (runtimeErrors.some(message => message.includes('Assignment to constant variable'))) {
    failures.push('Admin dashboard: click interaction caused a runtime exception');
  }

  const nativeProbe = await context.newPage();
  await nativeProbe.addInitScript(() => {
    window.AshianaNative = { isAndroid: () => true };
    window.__documentClickListeners = 0;
    const addEventListener = Document.prototype.addEventListener;
    Document.prototype.addEventListener = function(type, ...args) {
      if (this === document && type === 'click') window.__documentClickListeners += 1;
      return addEventListener.call(this, type, ...args);
    };
  });
  await nativeProbe.goto('http://127.0.0.1:4173/?login=student', { waitUntil: 'domcontentloaded' });
  await nativeProbe.waitForTimeout(100);
  const initialClickListeners = await nativeProbe.evaluate(() => window.__documentClickListeners);
  await nativeProbe.evaluate(async () => {
    for (let i = 0; i < 12; i += 1) {
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      await new Promise(resolve => requestAnimationFrame(resolve));
      probe.remove();
      await new Promise(resolve => requestAnimationFrame(resolve));
      window.dispatchEvent(new StorageEvent('storage', { key: 'synthetic-auth-state' }));
    }
  });
  const updatedClickListeners = await nativeProbe.evaluate(() => window.__documentClickListeners);
  if (updatedClickListeners !== initialClickListeners) {
    failures.push('Native login: DOM updates added duplicate document click handlers (' +
      initialClickListeners + ' → ' + updatedClickListeners + ')');
  }
  await nativeProbe.close();

  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
  for (const href of ['mailto:ashianapublicschool@gmail.com', 'tel:+919872500460']) {
    if (!(await page.locator('a[href="' + href + '"]').count())) failures.push('Login page: missing contact link ' + href);
  }

  await browser.close();
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('Mobile viewport, dashboard interactions, runtime errors, SEO metadata, Help menu and contact-link smoke tests passed.');
})().catch(error => { console.error(error); process.exit(1); });
