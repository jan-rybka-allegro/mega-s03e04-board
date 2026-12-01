async (page) => {
  const browser = page.context().browser();
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const incidents = [
    { id: 'INC-1', service: 'dispatch', region: 'EU', summary: '<img src=x>', severity: 'sev1', openedAt: '2026-11-12T03:03:00.000Z' },
    { id: 'INC-2', service: 'queue', region: 'EU', summary: 'Retrying', severity: 'sev2', openedAt: '2026-11-12T03:04:00.000Z' },
  ];
  const config = "export const API = 'https://example.test/api'; export const SESSION = 'test-session';";
  const context = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: 1280, height: 800 } });
  const board = await context.newPage();
  let releaseFirst;
  const firstResponse = new Promise((resolve) => { releaseFirst = resolve; });
  let polls = 0;
  let attempts = 0;
  let ackRequest;
  await board.route('**/config.js', (route) => route.fulfill({ contentType: 'text/javascript', body: config }));
  await board.route('https://example.test/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/incidents')) {
      polls += 1;
      if (polls === 1) await firstResponse;
      await route.fulfill({ json: { incidents: polls === 1 ? [incidents[0]] : incidents, cursor: `cursor-${polls}` } });
      return;
    }
    attempts += 1;
    ackRequest = { id: url.searchParams.get('id'), cursor: url.searchParams.get('cursor') };
    if (attempts === 1) {
      await route.fulfill({ status: 503, body: 'Unavailable' });
      return;
    }
    await route.fulfill({ json: { id: ackRequest.id, ackedAt: '2026-11-12T03:05:00.000Z', receipt: 'mock-receipt' } });
  });
  await board.goto('http://127.0.0.1:18743/', { waitUntil: 'domcontentloaded' });
  check(await board.getByTestId('loader').isVisible(), 'Loader should appear before the first response');
  releaseFirst();
  await board.getByTestId('incident-row').first().waitFor();
  check(await board.getByTestId('loader').count() === 0, 'Loader should be removed after loading');
  check(await board.locator('[data-id="INC-1"] time').getAttribute('datetime') === incidents[0].openedAt, 'Time must retain the UTC datetime');
  const berlinTime = await board.locator('[data-id="INC-1"] time').textContent();
  check(berlinTime.includes('12.11.2026') && berlinTime.includes('04:03'), 'Berlin must show local day-first time');
  check(await board.locator('[data-id="INC-1"] img').count() === 0, 'Incident text must not become HTML');
  const ackButton = board.locator('[data-id="INC-1"]').getByTestId('ack');
  await ackButton.click();
  await board.getByRole('alert').waitFor({ state: 'visible' });
  check(await ackButton.isEnabled(), 'Failed acknowledgments must remain retryable');
  await ackButton.click();
  await board.locator('[data-id="INC-1"]').getByTestId('acked').waitFor();
  check(ackRequest.id === 'INC-1' && ackRequest.cursor === 'cursor-1', 'Ack must send the selected ID and latest cursor');
  await board.waitForFunction(() => document.querySelectorAll('[data-testid="incident-row"]').length === 2, null, { timeout: 6000 });
  const order = await board.getByTestId('incident-row').evaluateAll((rows) => rows.map((row) => row.dataset.id));
  check(order.join(',') === 'INC-2,INC-1', 'New incidents must appear first without a reload');
  check(await board.locator('[data-id="INC-1"]').getByTestId('acked').count() === 1, 'Refresh must preserve acknowledged state');
  check(await board.locator('meta[name="build"]').getAttribute('content') === await board.getByTestId('build-sha').textContent(), 'Build markers must match');
  await board.screenshot({ path: '/Users/jan.rybka/code/MegaDev/s03e04-work/private/board-desktop.png', fullPage: true });
  await board.setViewportSize({ width: 375, height: 812 });
  check(!await board.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'Mobile layout must not overflow');
  await board.screenshot({ path: '/Users/jan.rybka/code/MegaDev/s03e04-work/private/board-mobile.png', fullPage: true });
  await context.close();

  const auckland = await browser.newContext({ locale: 'en-NZ', timezoneId: 'Pacific/Auckland' });
  const localBoard = await auckland.newPage();
  await localBoard.route('**/config.js', (route) => route.fulfill({ contentType: 'text/javascript', body: config }));
  await localBoard.route('https://example.test/api/**', (route) => route.fulfill({ json: { incidents: [incidents[0]], cursor: 'cursor-1' } }));
  await localBoard.goto('http://127.0.0.1:18743/');
  await localBoard.getByTestId('incident-row').waitFor();
  const aucklandTime = await localBoard.locator('time').textContent();
  check(aucklandTime.includes('12/11/2026') && aucklandTime.includes('04:03') && /pm/i.test(aucklandTime), 'Auckland must show its local time and date order');
  await auckland.close();

  const emptyContext = await browser.newContext();
  const emptyBoard = await emptyContext.newPage();
  await emptyBoard.route('**/config.js', (route) => route.fulfill({ contentType: 'text/javascript', body: config }));
  await emptyBoard.route('https://example.test/api/**', (route) => route.fulfill({ json: { incidents: [], cursor: 'cursor-1' } }));
  await emptyBoard.goto('http://127.0.0.1:18743/');
  await emptyBoard.getByTestId('empty').waitFor({ state: 'visible' });
  check(await emptyBoard.getByTestId('incident-row').count() === 0, 'Empty response must show no rows');
  await emptyContext.close();
  return { result: 'passed', berlinTime, aucklandTime, polls, order, ackAttempts: attempts };
}