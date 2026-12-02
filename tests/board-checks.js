async (page) => {
  const browser = page.context().browser();
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const incidents = [
    { id: 'INC-1', service: 'dispatch', region: 'EU', summary: '<img src=x>', severity: 'sev1', openedAt: '2026-11-12T03:03:00.000Z' },
    { id: 'INC-2', service: 'queue', region: 'EU', summary: 'Retrying', severity: 'sev2', openedAt: '2026-11-12T03:04:00.000Z' },
    { id: 'INC-3', service: 'queue', region: 'EU', summary: 'New incident', severity: 'sev1', openedAt: '2026-11-12T03:05:00.000Z' },
    { id: 'INC-4', service: 'queue', region: 'EU', summary: 'Another incident', severity: 'sev1', openedAt: '2026-11-12T03:06:00.000Z' },
  ];
  const config = "export const API = 'https://example.test/api'; export const SESSION = 'test-session';";
  const context = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: 1280, height: 800 } });
  const board = await context.newPage();
  let releaseFirst;
  const firstResponse = new Promise((resolve) => { releaseFirst = resolve; });
  let releaseThird;
  const thirdResponse = new Promise((resolve) => { releaseThird = resolve; });
  let releaseFourth;
  const fourthResponse = new Promise((resolve) => { releaseFourth = resolve; });
  let releaseFifth;
  const fifthResponse = new Promise((resolve) => { releaseFifth = resolve; });
  let polls = 0;
  let attempts = 0;
  let ackRequest;
  await board.route('**/config.js', (route) => route.fulfill({ contentType: 'text/javascript', body: config }));
  await board.route('https://example.test/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/incidents')) {
      polls += 1;
      if (polls === 1) await firstResponse;
      if (polls === 3) await thirdResponse;
      if (polls === 4) await fourthResponse;
      if (polls === 5) await fifthResponse;
      const current = polls < 5 ? incidents.slice(0, Math.min(polls, incidents.length)) : incidents.filter((incident) => incident.id !== 'INC-2');
      await route.fulfill({ json: { incidents: current, cursor: `cursor-${polls}` } });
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
  const confirmation = board.getByTestId('confirm');
  await ackButton.click();
  check(await confirmation.isVisible() && (await confirmation.textContent()).includes('INC-1'), 'Confirmation must name the selected incident');
  await board.getByTestId('confirm-cancel').click();
  check(attempts === 0 && await ackButton.isEnabled(), 'Canceling confirmation must not acknowledge the incident');
  await ackButton.click();
  await board.getByTestId('confirm-ack').click();
  await board.getByRole('alert').waitFor({ state: 'visible' });
  check(await ackButton.isEnabled(), 'Failed acknowledgments must remain retryable');
  await ackButton.click();
  await board.getByTestId('confirm-ack').click();
  await board.locator('[data-id="INC-1"]').getByTestId('acked').waitFor();
  check(ackRequest.id === 'INC-1' && ackRequest.cursor === 'cursor-1', 'Ack must send the selected ID and latest cursor');
  await board.waitForFunction(() => document.querySelectorAll('[data-testid="incident-row"]').length === 2, null, { timeout: 6000 });
  const order = await board.getByTestId('incident-row').evaluateAll((rows) => rows.map((row) => row.dataset.id));
  check(order.join(',') === 'INC-2,INC-1', 'New incidents must appear first without a reload');
  check(await board.locator('[data-id="INC-1"]').getByTestId('acked').count() === 1, 'Refresh must preserve acknowledged state');
  const bounds = await board.locator('[data-id="INC-2"]').getByTestId('ack').boundingBox();
  check(bounds, 'The intended incident must have an Ack control');
  await board.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  releaseThird();
  await board.waitForFunction(() => document.querySelector('[data-testid="incident-row"]')?.dataset.id === 'INC-3', null, { timeout: 6000 });
  await board.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  check(await confirmation.isVisible() && (await confirmation.textContent()).includes('INC-3'), 'The confirmation must name the inserted row');
  releaseFourth();
  await board.waitForFunction(() => document.querySelector('[data-testid="incident-row"]')?.dataset.id === 'INC-4', null, { timeout: 6000 });
  check((await confirmation.textContent()).includes('INC-3'), 'The confirmation must retain its incident while the list updates');
  await board.getByTestId('confirm-cancel').click();
  check(attempts === 2, 'Canceling the inserted row must not acknowledge it');
  check(await board.locator('meta[name="build"]').getAttribute('content') === await board.getByTestId('build-sha').textContent(), 'Build markers must match');
  await board.screenshot({ path: '/Users/jan.rybka/code/MegaDev/s03e04-work/private/board-desktop.png', fullPage: true });
  await board.setViewportSize({ width: 375, height: 812 });
  check(!await board.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'Mobile layout must not overflow');
  await board.screenshot({ path: '/Users/jan.rybka/code/MegaDev/s03e04-work/private/board-mobile.png', fullPage: true });
  await board.locator('[data-id="INC-2"]').getByTestId('ack').click();
  const confirmationBounds = await confirmation.boundingBox();
  check(confirmationBounds && confirmationBounds.x >= 0 && confirmationBounds.x + confirmationBounds.width <= 375, 'Mobile confirmation must fit the viewport');
  await board.screenshot({ path: '/Users/jan.rybka/code/MegaDev/s03e04-work/private/confirmation-mobile.png' });
  await board.keyboard.press('Escape');
  await confirmation.waitFor({ state: 'hidden' });
  check(attempts === 2, 'Escape must close confirmation without acknowledging');
  await board.locator('[data-id="INC-2"]').getByTestId('ack').click();
  releaseFifth();
  await board.locator('[data-id="INC-2"]').waitFor({ state: 'detached', timeout: 6000 });
  await board.getByTestId('confirm-ack').click();
  await board.getByRole('alert').waitFor({ state: 'visible' });
  check(attempts === 2 && (await board.getByRole('alert').textContent()).includes('INC-2'), 'A removed incident must not be acknowledged');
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