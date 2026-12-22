export async function attachPageSession(
  page,
  browserOrigin,
  appOrigin,
  cookie,
) {
  // Fulfill the document and its same-origin assets together. Chromium treats
  // a fulfilled document as public and can otherwise block its local assets.
  await page.route(`${browserOrigin}/**`, async (route) => {
    const url = new URL(route.request().url());
    const response = await globalThis.fetch(
      `${appOrigin}${url.pathname}${url.search}`,
      { headers: url.pathname === '/me' ? { Cookie: cookie } : {} },
    );
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: globalThis.Buffer.from(await response.arrayBuffer()),
    });
  });
}
